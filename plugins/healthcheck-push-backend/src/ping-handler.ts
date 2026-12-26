import type { RateLimiterService } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage } from "@checkstack/common";
import {
  resolveClientIp,
  trustedProxyHopsFromEnv,
} from "@checkstack/auth-backend-api";
import {
  isPushTokenShape,
  PUSH_API_PATH,
} from "@checkstack/healthcheck-push-common";
import type { PushRunRecorder } from "@checkstack/healthcheck-backend-api";
import { pushConfigSchema, type PushConfig } from "./config";
import type { EndpointStore } from "./endpoint-store";
import { rowSlice } from "./endpoint-store";
import { hashPushToken } from "./token";
import type { PushObservation } from "./observation";
import {
  PingRequestError,
  bearerToken,
  parsePingPath,
  readPingRequestFields,
  type PingFields,
} from "./ping-request";
import { deadlineAfter, runDeadline } from "./schedule";

/** Pings accepted per client IP per minute (checked before any token lookup). */
export const PING_LIMIT_PER_IP_PER_MINUTE = 300;
/** The shared bucket when no client IP can be resolved (no proxy header). */
export const PING_LIMIT_UNKNOWN_IP_PER_MINUTE = 3000;
/** Pings accepted per endpoint per minute. */
export const PING_LIMIT_PER_ENDPOINT_PER_MINUTE = 60;
/** A repeat of the same finish status within this window is coalesced. */
export const PING_COALESCE_WINDOW_MS = 10_000;
const RATE_WINDOW_MS = 60_000;

const NOT_FOUND = (): Response =>
  Response.json({ error: "Not Found" }, { status: 404 });

const OK = (): Response =>
  new Response("OK", { status: 200, headers: { "content-type": "text/plain" } });

/** The part of the endpoint store the ping handler uses. */
export type PingStore = Pick<
  EndpointStore,
  "dbNow" | "findByTokenHash" | "applyStart" | "applyFinish"
>;

export interface PingHandlerDeps {
  store: PingStore;
  recorder: PushRunRecorder;
  rateLimiter: Pick<RateLimiterService, "take">;
  logger: Logger;
  /** Overridable for tests; defaults to the process env. */
  trustedProxyHops?: number | undefined;
}

/**
 * Whether a finish ping repeats the previous one inside the coalescing window.
 * A different status is never coalesced (an `ok` right before a `fail` must
 * not hide the failure), and neither is a ping that closes a started run.
 */
export function shouldCoalesce({
  lastPingAt,
  lastPingStatus,
  hasStartedRun,
  status,
  now,
}: {
  lastPingAt: Date | null;
  lastPingStatus: string | null;
  hasStartedRun: boolean;
  status: "ok" | "fail";
  now: Date;
}): boolean {
  if (!lastPingAt || hasStartedRun) return false;
  if (lastPingStatus !== status) return false;
  return now.getTime() - lastPingAt.getTime() < PING_COALESCE_WINDOW_MS;
}

/** The finish status a ping resolves to: the path, the fields, the exit code. */
export function resolveFinishStatus({
  action,
  fields,
}: {
  action: { kind: "ok" } | { kind: "fail" } | { kind: "exit"; exitCode: number };
  fields: PingFields;
}): { status: "ok" | "fail"; exitCode: number | undefined } {
  const exitCode =
    action.kind === "exit" ? action.exitCode : fields.exitCode;
  const failed =
    action.kind === "fail" ||
    fields.status === "fail" ||
    (exitCode !== undefined && exitCode !== 0);
  return { status: failed ? "fail" : "ok", exitCode };
}

/**
 * The raw HTTP handler of `/api/push/<token>[/start|/fail|/<exit code>]`.
 *
 * It authenticates by the token alone (the platform mounts it before auth):
 * the token's SHA-256 hash is one indexed lookup. EVERY reason a ping cannot
 * be taken - a malformed path, an unknown token, a paused check, a removed
 * assignment - answers the same 404, so the response never says whether a
 * token exists. Rate limits (per IP before the lookup, per endpoint after) run
 * on the shared platform limiter, so they hold across pods.
 */
export function createPingHandler(deps: PingHandlerDeps) {
  const { store, recorder, rateLimiter, logger } = deps;
  const trustedProxyHops = deps.trustedProxyHops ?? trustedProxyHopsFromEnv();

  const limited = async ({
    key,
    max,
  }: {
    key: string;
    max: number;
  }): Promise<Response | undefined> => {
    const verdict = await rateLimiter.take({ key, max, windowMs: RATE_WINDOW_MS });
    if (verdict.allowed) return undefined;
    return Response.json(
      { error: "Too many requests" },
      {
        status: 429,
        headers: { "retry-after": String(Math.ceil(verdict.retryAfterMs / 1000)) },
      },
    );
  };

  return async function handlePing(request: Request): Promise<Response> {
    try {
      return await handle(request);
    } catch (error) {
      // Never echo internals (or the token-bearing URL) to the caller.
      logger.error(`Push ping failed: ${extractErrorMessage(error)}`);
      return Response.json({ error: "Internal error" }, { status: 500 });
    }
  };

  async function handle(request: Request): Promise<Response> {
    if (request.method !== "GET" && request.method !== "POST" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { allow: "GET, POST, HEAD" },
      });
    }
    const url = new URL(request.url);
    if (!url.pathname.startsWith(PUSH_API_PATH)) return NOT_FOUND();

    // Per-IP limit first: it also bounds how fast anyone can probe tokens.
    const ip = resolveClientIp({ headers: request.headers, trustedProxyHops });
    const ipLimited = await limited({
      key: `ip:${ip ?? "unknown"}`,
      max: ip ? PING_LIMIT_PER_IP_PER_MINUTE : PING_LIMIT_UNKNOWN_IP_PER_MINUTE,
    });
    if (ipLimited) return ipLimited;

    const parsed = parsePingPath({ pathname: url.pathname });
    if (!parsed.ok) return NOT_FOUND();
    const token = parsed.token ?? bearerToken({ headers: request.headers });
    if (!token || !isPushTokenShape(token)) return NOT_FOUND();

    const endpoint = await store.findByTokenHash({
      tokenHash: hashPushToken({ token }),
    });
    if (!endpoint) return NOT_FOUND();

    const endpointLimited = await limited({
      key: `endpoint:${endpoint.id}`,
      max: PING_LIMIT_PER_ENDPOINT_PER_MINUTE,
    });
    if (endpointLimited) return endpointLimited;

    const slice = rowSlice({ row: endpoint });
    const state = await recorder.getSliceState({ slice });
    // Paused, unassigned or removed: indistinguishable from an unknown token.
    if (state.kind !== "active") return NOT_FOUND();
    const config = pushConfigSchema.safeParse(state.config);
    if (!config.success) {
      logger.error(`Push endpoint ${endpoint.id}: the check's config is invalid`);
      return Response.json({ error: "Internal error" }, { status: 500 });
    }

    let fields: PingFields = {};
    if (request.method !== "HEAD") {
      let read: Awaited<ReturnType<typeof readPingRequestFields>>;
      try {
        read = await readPingRequestFields({ request });
      } catch (error) {
        if (error instanceof PingRequestError) {
          return Response.json({ error: error.message }, { status: 400 });
        }
        throw error;
      }
      if (read.tooLarge) {
        return Response.json({ error: "Payload Too Large" }, { status: 413 });
      }
      fields = read.fields;
    }

    const now = await store.dbNow();
    if (parsed.action.kind === "start") {
      await acceptStart({ id: endpoint.id, config: config.data, now });
      return OK();
    }
    return acceptFinish({
      endpoint,
      slice,
      config: config.data,
      fields,
      action: parsed.action,
      now,
      clientKey: request.headers.get("idempotency-key")?.trim().slice(0, 100) || undefined,
    });
  }

  async function acceptStart({
    id,
    config,
    now,
  }: {
    id: string;
    config: PushConfig;
    now: Date;
  }): Promise<void> {
    await store.applyStart({
      id,
      at: now,
      // Only a check that expects start pings watches the run.
      nextDeadline: config.expectStartPing
        ? runDeadline({ config, startedAt: now })
        : undefined,
    });
  }

  async function acceptFinish({
    endpoint,
    slice,
    config,
    fields,
    action,
    now,
    clientKey,
  }: {
    clientKey: string | undefined;
    endpoint: NonNullable<Awaited<ReturnType<PingStore["findByTokenHash"]>>>;
    slice: ReturnType<typeof rowSlice>;
    config: PushConfig;
    fields: PingFields;
    action: { kind: "ok" } | { kind: "fail" } | { kind: "exit"; exitCode: number };
    now: Date;
  }): Promise<Response> {
    const { status, exitCode } = resolveFinishStatus({ action, fields });
    if (
      shouldCoalesce({
        lastPingAt: endpoint.lastPingAt,
        lastPingStatus: endpoint.lastPingStatus,
        hasStartedRun: endpoint.lastStartAt !== null,
        status,
        now,
      })
    ) {
      return OK();
    }

    const measuredMs = endpoint.lastStartAt
      ? Math.max(0, now.getTime() - endpoint.lastStartAt.getTime())
      : undefined;
    const durationMs = fields.durationMs ?? measuredMs;
    const observation: PushObservation = {
      status,
      ...(exitCode === undefined ? {} : { exitCode }),
      ...(durationMs === undefined ? {} : { durationMs }),
      ...(fields.message === undefined ? {} : { message: fields.message }),
      ...(fields.payload === undefined ? {} : { payload: fields.payload }),
      receivedAt: now.toISOString(),
      ...(endpoint.lastPingAt
        ? {
            sincePreviousPingSeconds:
              Math.round((now.getTime() - endpoint.lastPingAt.getTime()) / 100) / 10,
          }
        : {}),
    };

    // One key per LOGICAL ping: the caller's `Idempotency-Key`, else the state
    // this ping builds on (the previous finish). A retry of a ping whose state
    // write failed sees the same previous state, so it records nothing new; the
    // next genuine ping sees the advanced state and gets a new key.
    const idempotencyKey = `push-ping:${endpoint.id}:${
      clientKey ?? `${endpoint.lastPingAt?.getTime() ?? "first"}:${status}`
    }`;

    // Record the run FIRST: if the state write then fails the job's retry
    // yields a duplicate run (harmless), never a lost one.
    const recorded = await recorder.recordObservedRun({
      slice,
      observation,
      observedAt: now,
      idempotencyKey,
    });
    if (!recorded) return NOT_FOUND();

    await store.applyFinish({
      id: endpoint.id,
      observation,
      at: now,
      nextDeadline: deadlineAfter({ config, from: now }),
    });
    return OK();
  }
}
