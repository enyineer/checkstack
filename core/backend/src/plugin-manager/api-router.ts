import { assertHookEmittable } from "@checkstack/backend-api/host";
import {
  hostServices,
  notifyUnhandledError,
} from "@checkstack/backend-api/host";
import type { Hono, Context } from "hono";
import type { OutboxExecutor, SafeDatabase } from "@checkstack/backend-api";
import { RPCHandler } from "@orpc/server/fetch";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { SmartCoercionPlugin } from "@orpc/json-schema";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";
import {
  coreServices,
  AuthService,
  AuthUser,
  RpcContext,
  Fetch,
  resolveActor,
  type EmitHookFn,
} from "@checkstack/backend-api";
import type { QueueManager } from "@checkstack/queue-api";
import type { CacheManager } from "@checkstack/cache-api";
import type { ServiceRegistry } from "../services/service-registry";
import type { EventBus } from "@checkstack/backend-api";
import type { Signal } from "@checkstack/signal-common";
import { type PluginMetadata, Logger, type Hook } from "@checkstack/common";
import {
  DEFAULT_API_VERSION,
  splitVersionedApiPath,
  corePluginMetadata,
} from "@checkstack/common/host";
import {
  lookupVersionedRouter,
  stripVersionSegment,
  unknownVersionBody,
} from "./versioned-router";
import { serveLegacyProcedure } from "./legacy-api-dispatch";
import { rootLogger } from "../logger";
import { extractErrorMessage } from "@checkstack/common";
import { authenticationUnavailableResponse } from "./request-authentication";
import { mapDatabaseUnavailable, mapPgErrorToHttp, isClientRejection } from "./pg-http-errors";
import { matchTopLevelHandler } from "./top-level-handlers";

interface RouteHandlerDeps {
  registry: ServiceRegistry;
  pluginRpcRouters: Map<string, unknown>;
  pluginMetadataRegistry: Map<string, PluginMetadata>;
}

interface ResolvedRequestContext {
  context: RpcContext;
  logger: Logger;
}

type ContextResult =
  | { ok: true; resolved: ResolvedRequestContext }
  | { ok: false; response: Response };

/**
 * The handler's response with the headers a procedure put on
 * `context.responseHeaders`. `Set-Cookie` is appended per cookie (never
 * joined); any other header a procedure set replaces the handler's value.
 */
export function withResponseHeaders({
  response,
  extra,
}: {
  response: Response;
  extra: Headers | undefined;
}): Response {
  if (!extra) return response;
  const cookies = extra.getSetCookie();
  let others = false;
  // eslint-disable-next-line unicorn/no-array-for-each
  extra.forEach((_value, key) => {
    if (key.toLowerCase() !== "set-cookie") others = true;
  });
  if (cookies.length === 0 && !others) return response;
  const headers = new Headers(response.headers);
  // eslint-disable-next-line unicorn/no-array-for-each
  extra.forEach((value, key) => {
    if (key.toLowerCase() !== "set-cookie") headers.set(key, value);
  });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function createServiceGetter(registry: ServiceRegistry) {
  return async function getService<T>(ref: {
    id: string;
    T: T;
  }): Promise<T | undefined> {
    try {
      return await registry.get(ref, corePluginMetadata);
    } catch {
      return undefined;
    }
  };
}

/**
 * Resolve auth + core services and build the per-request RpcContext.
 * Shared between the oRPC `/api/*` handler and the REST `/rest/*` handler.
 */
async function resolveRequestContext({
  c,
  request,
  pluginId,
  deps,
}: {
  c: Context;
  request: Request;
  pluginId: string;
  deps: RouteHandlerDeps;
}): Promise<ContextResult> {
  const getService = createServiceGetter(deps.registry);
  const pathname = new URL(request.url).pathname;

  const logger = await getService(coreServices.logger);
  const auth = await getService(coreServices.auth);
  const db = await getService(coreServices.database);
  const fetch = await getService(coreServices.fetch);
  const queueManager = await getService(coreServices.queueManager);
  const cacheManager = await getService(coreServices.cacheManager);
  const eventBus = await getService(hostServices.eventBus);
  // Optional: a procedure's `meta.emits` needs it; without one it logs and skips.
  const signalService = await getService(coreServices.signalService);
  // Optional: provided by the GitOps plugin; a procedure's `meta.gitops` lock
  // needs it, without one nothing is locked.
  const gitopsLock = await getService(coreServices.gitopsLock);

  if (
    !auth ||
    !logger ||
    !db ||
    !fetch ||
    !queueManager ||
    !cacheManager ||
    !eventBus
  ) {
    const missing = [
      !auth && "auth",
      !logger && "logger",
      !db && "db",
      !fetch && "fetch",
      !queueManager && "queueManager",
      !cacheManager && "cacheManager",
      !eventBus && "eventBus",
    ]
      .filter(Boolean)
      .join(", ");
    (logger ?? rootLogger).error(
      `${pathname}: core services not initialized — missing: ${missing}`,
    );
    return {
      ok: false,
      response: c.json({ error: "Core services not initialized" }, 500),
    };
  }

  let user: AuthUser | undefined;
  try {
    user = await (auth as AuthService).authenticate(request);
  } catch (error) {
    const response = authenticationUnavailableResponse({ error, pathname });
    if (!response) throw error;
    return { ok: false, response };
  }

  const pluginMetadata: PluginMetadata | undefined =
    deps.pluginMetadataRegistry.get(pluginId);

  const emitHook: EmitHookFn = async <T>({
    hook,
    payload,
    tx,
    occurredAt,
  }: {
    hook: Hook<T>;
    payload: T;
    tx?: OutboxExecutor;
    occurredAt?: Date;
  }) => {
    if (pluginMetadata) {
      assertHookEmittable({ plugin: pluginMetadata, hookId: hook.id });
    }
    // Capture the authenticated caller as the event actor so automations can
    // filter on who/what caused the event (falls back to the system actor for
    // unauthenticated callers).
    await (eventBus as EventBus).emit({
      hook,
      payload,
      ...(tx ? { tx } : {}),
      occurredAt,
      meta: {
        actor: resolveActor(user),
      },
    });
  };

  if (!pluginMetadata) {
    // No metadata for this pluginId. The common cause is a client requesting an
    // unknown plugin (typo / probing) - a 404, not a 500. A genuine
    // misconfiguration (a core router that forgot
    // pluginManager.registerCorePluginMetadata()) surfaces the same way, so we
    // log it for diagnosis, but at warn level since the dominant case is a
    // client error and erroring on every bad path would be noise.
    (logger as Logger).warn(
      `${pathname}: no plugin metadata registered for pluginId='${pluginId}'. ` +
        `Either the plugin id is unknown (client typo / probe), or a core ` +
        `router did not call pluginManager.registerCorePluginMetadata().`,
    );
    return {
      ok: false,
      response: c.json({ error: "Not Found" }, 404),
    };
  }

  const context: RpcContext = {
    pluginMetadata,
    auth: auth as AuthService,
    logger: logger as Logger,
    db: db as SafeDatabase<Record<string, unknown>>,
    fetch: fetch as Fetch,
    queueManager: queueManager as QueueManager,
    cacheManager: cacheManager as CacheManager,
    user,
    // The incoming request's headers, so a handler can forward the caller's OWN
    // auth (session cookie / bearer) when it re-enters the router as the same
    // user - e.g. an AI tool's user-scoped rpcClient (proposeTool/applyTool).
    // Also read by correlationMiddleware for the inbound correlation id.
    requestHeaders: request.headers,
    // Headers a procedure (or middleware) adds to its response, merged onto
    // the actual Response by the handler below (e.g. the session cookies of a
    // browser-flow sign-in, the correlation id).
    responseHeaders: new Headers(),
    emitHook,
    ...(gitopsLock ? { gitopsLock } : {}),
    ...(signalService
      ? {
          broadcastSignal: <T>(args: { signal: Signal<T>; payload: T }) =>
            signalService.broadcast(args),
        }
      : {}),
  };

  return { ok: true, resolved: { context, logger: logger as Logger } };
}

/**
 * The single-plugin root router for one request: `{ [pluginId]: router }`.
 * Version selection already happened (the router is the plugin's router for the
 * requested contract version), so only the addressed plugin is mounted. This is
 * also far cheaper than rebuilding the whole plugin table per request.
 */
function buildRpcRouter({
  pluginId,
  router,
}: {
  pluginId: string;
  router: unknown;
}): Record<string, unknown> {
  return { [pluginId]: router };
}

function logHandlerError({
  error,
  pathname,
  logger,
  protocolLabel,
}: {
  error: unknown;
  pathname: string;
  logger: Logger | undefined;
  protocolLabel: string;
}) {
  const target = (logger ?? rootLogger) as Logger;
  target.error(
    `${protocolLabel} ${pathname} failed: ${errorMessageWithCause(error)}`,
  );
  const stack =
    error !== null && typeof error === "object" && "stack" in error
      ? (error as { stack: string }).stack
      : undefined;
  if (stack) {
    target.error(`Stack trace: ${stack}`);
  }
}

/**
 * An error's message with the message of what caused it. A query error says only
 * which query failed; the reason ("column x does not exist") is in its cause.
 */
export function errorMessageWithCause(error: unknown): string {
  const message = extractErrorMessage(error);
  const cause =
    typeof error === "object" && error !== null && "cause" in error
      ? error.cause
      : undefined;
  if (cause === undefined || cause === null) return message;
  const reason = extractErrorMessage(cause);
  return message.includes(reason) ? message : `${message} (cause: ${reason})`;
}

/** The issue list oRPC attaches to a rejected input. */
const InputIssuesSchema = z.object({
  issues: z
    .array(
      z.object({
        message: z.string(),
        path: z.array(z.union([z.string(), z.number()])).optional(),
      }),
    )
    .min(1),
});

/**
 * "Input validation failed" with WHERE and WHY: a caller that only logs the
 * message (a job, a plugin's outbox) otherwise never learns which field it got
 * wrong. The full list stays in `data.issues`. `undefined` for any other error.
 */
export function describeInputError(error: unknown): ORPCError<string, unknown> | undefined {
  if (!(error instanceof ORPCError) || error.message !== "Input validation failed") {
    return undefined;
  }
  const parsed = InputIssuesSchema.safeParse(error.data);
  if (!parsed.success) return undefined;
  const [first, ...rest] = parsed.data.issues;
  const where = first.path?.join(".") || "input";
  const more = rest.length > 0 ? ` (and ${rest.length} more)` : "";
  return new ORPCError(error.code, {
    status: error.status,
    message: `Input validation failed: ${where}: ${first.message}${more}`,
    data: error.data,
    cause: error.cause,
  });
}

/**
 * Shared interceptor catch path for both the RPC and REST handlers. A Postgres
 * driver error caused by bad client input (bad uuid, out-of-range int, over-long
 * string, constraint violation) is mapped to the correct 4xx `ORPCError` and
 * logged at warn (it is a client mistake, not a server fault). A 4xx the
 * contract itself raised (401/403/404/409/...) is the authorization or
 * validation layer working as designed, so it is logged at DEBUG without a
 * stack: the access-log middleware already reports every 4xx response at warn
 * with its method, path and status, and duplicating that as an error-level
 * stack made routine anonymous traffic look like the server was breaking.
 * A query that failed because the database is slow or away is a 503, which
 * clients try again.
 * Everything else keeps the existing error-level logging + rethrow so genuine
 * 500s stay loud.
 */
function rethrowAsHttpError({
  error,
  pathname,
  logger,
  protocolLabel,
  pluginId,
}: {
  error: unknown;
  pathname: string;
  logger: Logger | undefined;
  protocolLabel: string;
  pluginId?: string;
}): never {
  const mapped = mapPgErrorToHttp(error);
  if (mapped) {
    (logger ?? rootLogger).warn(
      `${protocolLabel} ${pathname}: ${mapped.code} (${extractErrorMessage(error)})`,
    );
    throw mapped;
  }
  if (isClientRejection(error)) {
    const rejection = describeInputError(error) ?? error;
    (logger ?? rootLogger).debug(
      `${protocolLabel} ${pathname}: ${rejection.status} ${rejection.code} (${extractErrorMessage(rejection)})`,
    );
    throw rejection;
  }
  const unavailable = mapDatabaseUnavailable(error);
  if (unavailable) {
    // Loud, but without a stack: many calls fail at once, all for one reason.
    (logger ?? rootLogger).error(
      `${protocolLabel} ${pathname}: ${unavailable.code} (${errorMessageWithCause(error)})`,
    );
    throw unavailable;
  }
  logHandlerError({ error, pathname, logger, protocolLabel });
  // Opt-in usage reporting observes genuine 500s only (never client errors).
  notifyUnhandledError({ error, pluginId });
  throw error;
}

/**
 * Creates the API route handler for Hono.
 * Serves oRPC's native RPC wire protocol at /api/:pluginId/v:version/* for
 * every registered contract version; /api/:pluginId/* is a permanent alias of
 * v1.
 */
export function createApiRouteHandler({
  registry,
  pluginRpcRouters,
  pluginHttpHandlers,
  pluginMetadataRegistry,
}: {
  registry: ServiceRegistry;
  pluginRpcRouters: Map<string, unknown>;
  pluginHttpHandlers: Map<string, (req: Request) => Promise<Response>>;
  pluginMetadataRegistry: Map<string, PluginMetadata>;
}) {
  const deps: RouteHandlerDeps = {
    registry,
    pluginRpcRouters,
    pluginMetadataRegistry,
  };

  function findHttpHandler(pathname: string) {
    // Native plugin HTTP handlers, sorted longest-prefix first.
    const sortedHandlers = [...pluginHttpHandlers.entries()].toSorted(
      function (a, b) {
        return b[0].length - a[0].length;
      },
    );
    return sortedHandlers.find(([path]) => pathname.startsWith(path))?.[1];
  }

  async function serve({ c, request }: { c: Context; request: Request }): Promise<Response> {
    const pathname = new URL(request.url).pathname;

    // Top-level `/api/{segment}` mounts (e.g. push-check pings) are not plugin
    // ids: serve them BEFORE plugin resolution and authentication, because the
    // handler owns authenticating its callers (a token in the URL). A real
    // plugin id always wins over a same-named mount.
    const topLevel = matchTopLevelHandler({
      pathname,
      isPluginId: (id) => pluginMetadataRegistry.has(id),
    });
    if (topLevel) return topLevel(request);

    const split = splitVersionedApiPath({ pathname, prefix: "/api" });
    if (split && !split.versioned) {
      const legacy = await serveLegacyProcedure({
        request,
        prefix: "/api",
        pluginId: split.pluginId,
        procedure: split.rest.slice(1),
        dispatch: (current) => serve({ c, request: current }),
      });
      if (legacy) return legacy;
    }
    const pluginId = split?.pluginId ?? (c.req.param("pluginId") || "");
    const version = split?.version ?? DEFAULT_API_VERSION;
    const versioned = split?.versioned ?? false;

    const { router, availableVersions } = lookupVersionedRouter({
      routers: pluginRpcRouters,
      pluginId,
      version,
    });
    const httpHandler = findHttpHandler(pathname);

    // A versioned request for a version the plugin does not serve (and that no
    // native HTTP handler owns) is a clear 404, before any auth work.
    if (versioned && router === undefined && !httpHandler && availableVersions.length > 0) {
        return c.json(
          unknownVersionBody({ pluginId, version, availableVersions }),
          404,
        );
      }

    const result = await resolveRequestContext({ c, request, pluginId, deps });
    if (!result.ok) return result.response;
    const { context, logger } = result.resolved;

    if (router === undefined) {
      logger.debug(`RPC mismatch for: ${request.method} ${pathname}`);
      if (httpHandler) return httpHandler(request);
      return c.json({ error: "Not Found" }, 404);
    }

    const rpcHandler = new RPCHandler(
      buildRpcRouter({ pluginId, router }) as ConstructorParameters<
        typeof RPCHandler
      >[0],
      {
        interceptors: [
          async ({ next, ...rest }) => {
            try {
              return await next(rest);
            } catch (error) {
              rethrowAsHttpError({
                error,
                pathname,
                logger,
                protocolLabel: "RPC",
                pluginId,
              });
            }
          },
        ],
      },
    );

    const { matched, response } = await rpcHandler.handle(
      stripVersionSegment({
        request,
        pluginId,
        version,
        versioned,
      }),
      { prefix: "/api", context },
    );

    if (matched) {
      const merged = withResponseHeaders({
        response,
        extra: context.responseHeaders,
      });
      return c.newResponse(merged.body, merged);
    }

    logger.debug(`RPC mismatch for: ${request.method} ${pathname}`);

    // Fall through to native plugin HTTP handlers (longest prefix first).
    if (httpHandler) return httpHandler(request);

    return c.json({ error: "Not Found" }, 404);
  }

  return (c: Context): Promise<Response> => serve({ c, request: c.req.raw });
}

/**
 * Creates the REST route handler for Hono.
 * Serves the REST/OpenAPI shape of the same oRPC contract at
 * /rest/:pluginId/v:version/* (and /rest/:pluginId/* as a permanent alias of v1).
 * Standard JSON bodies / query params work here — matches /api/openapi.json.
 */
export function createRestRouteHandler({
  registry,
  pluginRpcRouters,
  pluginMetadataRegistry,
}: {
  registry: ServiceRegistry;
  pluginRpcRouters: Map<string, unknown>;
  pluginMetadataRegistry: Map<string, PluginMetadata>;
}) {
  const deps: RouteHandlerDeps = {
    registry,
    pluginRpcRouters,
    pluginMetadataRegistry,
  };

  async function serve({ c, request }: { c: Context; request: Request }): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    const split = splitVersionedApiPath({ pathname, prefix: "/rest" });
    if (split && !split.versioned) {
      const legacy = await serveLegacyProcedure({
        request,
        prefix: "/rest",
        pluginId: split.pluginId,
        procedure: split.rest.slice(1),
        dispatch: (current) => serve({ c, request: current }),
      });
      if (legacy) return legacy;
    }
    const pluginId = split?.pluginId ?? (c.req.param("pluginId") || "");
    const version = split?.version ?? DEFAULT_API_VERSION;
    const versioned = split?.versioned ?? false;

    const { router, availableVersions } = lookupVersionedRouter({
      routers: pluginRpcRouters,
      pluginId,
      version,
    });
    if (versioned && router === undefined && availableVersions.length > 0) {
      return c.json(
        unknownVersionBody({ pluginId, version, availableVersions }),
        404,
      );
    }

    const result = await resolveRequestContext({ c, request, pluginId, deps });
    if (!result.ok) return result.response;
    const { context, logger } = result.resolved;

    if (router === undefined) {
      logger.debug(`REST mismatch for: ${request.method} ${pathname}`);
      return c.json({ error: "Not Found" }, 404);
    }

    const restHandler = new OpenAPIHandler(
      buildRpcRouter({ pluginId, router }) as ConstructorParameters<
        typeof OpenAPIHandler
      >[0],
      {
        // REST query/path/header values are ALWAYS strings on the wire, but
        // contract input schemas declare real types (e.g. `includeResolved:
        // z.boolean()`, numbers, dates). Without coercion, oRPC validation
        // rejects `?includeResolved=true` with "expected boolean, received
        // string". SmartCoercionPlugin reads each procedure's JSON schema and
        // coerces the string into the declared type BEFORE validation -
        // crucially mapping the string "false" to `false` (unlike
        // `z.coerce.boolean()`, where `Boolean("false") === true`). The native
        // RPC handler at /api/* needs no coercion: its wire codec already
        // preserves booleans/numbers, so this plugin is REST-only.
        plugins: [
          new SmartCoercionPlugin({
            schemaConverters: [new ZodToJsonSchemaConverter()],
          }),
        ],
        interceptors: [
          async ({ next, ...rest }) => {
            try {
              return await next(rest);
            } catch (error) {
              rethrowAsHttpError({
                error,
                pathname,
                logger,
                protocolLabel: "REST",
                pluginId,
              });
            }
          },
        ],
      },
    );

    const { matched, response } = await restHandler.handle(
      stripVersionSegment({
        request,
        pluginId,
        version,
        versioned,
      }),
      { prefix: "/rest", context },
    );

    if (matched) {
      const merged = withResponseHeaders({
        response,
        extra: context.responseHeaders,
      });
      return c.newResponse(merged.body, merged);
    }

    logger.debug(`REST mismatch for: ${request.method} ${pathname}`);
    return c.json({ error: "Not Found" }, 404);
  }

  return (c: Context): Promise<Response> => serve({ c, request: c.req.raw });
}

/**
 * Registers the /api/:pluginId/* route with Hono.
 */
export function registerApiRoute(
  rootRouter: Hono,
  handler: ReturnType<typeof createApiRouteHandler>,
) {
  rootRouter.all("/api/:pluginId/*", handler);
}

/**
 * Registers the /rest/:pluginId/* route with Hono.
 */
export function registerRestRoute(
  rootRouter: Hono,
  handler: ReturnType<typeof createRestRouteHandler>,
) {
  rootRouter.all("/rest/:pluginId/*", handler);
}
