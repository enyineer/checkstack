import { noBackendExportError } from "./plugin-manager/register-plugin";
import { hostServices, installProcessErrorHandlers, stampPeerIp } from "@checkstack/backend-api/host";
import { parseInstanceNamespace, createInstanceRuntime, type WsConnectionHandlers } from "@checkstack/backend-api/host";
import type { Server } from "bun";
import { type Context, Hono } from "hono";
import { TrieRouter } from "hono/router/trie-router";
import { PluginManager } from "./plugin-manager";
import {
  createBodyLimitMiddleware,
  MAX_PLUGIN_UPLOAD_BYTES,
} from "./plugin-manager/http-body-limits";
import { redactTopLevelPath } from "./plugin-manager/top-level-handlers";
import { runCoreMigrations } from "./utils/run-core-migrations";
import { checkSessionTimeZone } from "./utils/database-client";
import { db, adminPool, lockPool } from "./db";
import {
  createShutdownCoordinator,
  parseShutdownTimeoutMs,
  closeSocketsGoingAway,
  listenForSelfCallsOnly,
  systemClock,
  waitForDrain,
  type ShutdownStep,
} from "./shutdown";
import path from "node:path";
import { resolveRuntimePluginsDir } from "./runtime-plugins-dir";
import fs from "node:fs";
import { rootLogger } from "./logger";
import { detectInsecureDefaults } from "./utils/insecure-defaults";
import {
  describeStartupError,
  formatStartupError,
} from "./utils/startup-error";
import { RELEASE_VERSION } from "./generated/release-version";
import {
  coreServices,
  coreHooks,
  publicHostResolverExtensionPoint,
  publicPathExtensionPoint,
  queueBackendExtensionPoint,
  cacheBackendExtensionPoint,
  pluginInstallerExtensionPoint,
  OUTWARD_STALE_AFTER_SECONDS,
} from "@checkstack/backend-api";
import {
  DEV_PERSONAS,
  devPersonaSchema,
  countLabel,
  extractErrorMessage,
  flattenAccessRules,
  pluginErrorCodeOf,
} from "@checkstack/common";
import {
  DEFAULT_DEV_PERSONA,
  DEV_PERSONA_ENV,
  FRONTEND_PLUGIN_TYPES,
  hasFrontendPart,
  isFirstPartyPackage,
  parsePluginAssetPath,
  pluginError,
  stripApiVersionFromPath,
  DOCS_BASE_PATH,
} from "@checkstack/common/host";
import {
  createPublicHostRegistry,
  matchPublicRequest,
  normalizeHost,
  resolveRequestHost,
} from "./public-host/registry";
import { createPublicPathRegistry } from "./public-host/public-path-registry";
import { createHostRoutingMiddleware } from "./public-host/middleware";
import { createCorsOriginResolver } from "./public-host/cors";
import { injectBootstrap } from "./bootstrap-html";
import { createSecurityHeadersMiddleware } from "./security-headers";
import { plugins } from "./schema";
import { eq, and, inArray } from "drizzle-orm";
import { frontendSignalForHook } from "./services/frontend-lifecycle-signals";
import { QueuePluginRegistryImpl } from "./services/queue-plugin-registry";
import { QueueManagerImpl } from "./services/queue-manager";
import {
  SkippedJobsRecorder,
  createPostgresSkippedJobsStore,
} from "./services/skipped-jobs";
import { CachePluginRegistryImpl } from "./services/cache-plugin-registry";
import { createScopedCache } from "@checkstack/cache-api";
import { CacheManagerImpl } from "./services/cache-manager";
import {
  REVALIDATE_CACHE_CONTROL,
  respondCacheable,
  strongEtag,
} from "./static/http-caching";
import {
  createCachedPluginAssetLookup,
  localPluginAssetRecord,
  createHostAssetHandler,
  invalidatePluginAssetRecord,
  servePluginAsset,
  serveHostFile,
} from "./static/frontend-static";
import { PostgresPluginArtifactStore } from "./services/plugin-artifact-store";
import { DefaultPluginInstallerRegistry } from "./services/plugin-installers/installer-registry";
import { randomUUID } from "node:crypto";
import { PluginEventRecorder } from "./services/plugin-event-recorder";
import { mayWriteOnRoute, privateChannelUserId } from "./utils/route-access";
import { admitSignalSocket } from "./signal-socket-admission";
import { createPluginInstanceStates } from "./services/plugin-instance-states";
import { createPluginJobs } from "./plugin-manager/plugin-jobs";
import { verificationSweepJob } from "./services/verification";
import { legacyRename } from "@checkstack/backend-api";
import { setPluginLegacyApi } from "./plugin-manager/legacy-api-dispatch";
import { incompatiblePluginsNotice } from "./plugin-manager/upgrade-notice";
import { upgradeNoticeExtensionPoint } from "@checkstack/updates-backend-api";
import { aboutInfo } from "./services/about-info";
import { createPluginManagerRouter } from "./services/plugin-manager-router";
import {
  pluginMetadata as pluginManagerMetadata,
  pluginManagerAccess,
} from "@checkstack/pluginmanager-common";
import { pluginmanagerCapabilities } from "@checkstack/pluginmanager-common/host";
import {
  extractPackageJson,
  tryExtractBundle,
  MAX_TARBALL_SIZE_BYTES,
} from "./services/plugin-installers/tarball-utils";
import {
  createWebSocketHandler,
  SignalServiceImpl,
  type WebSocketData,
} from "@checkstack/signal-backend";
import type { BackendPlugin } from "@checkstack/backend-api";
import { createAdvisoryLockService } from "@checkstack/backend-api/host";
import { runtimePackageDir } from "./services/plugin-installers/runtime-package-dir";
import { createDevAuthService } from "./services/dev-auth";
import {
  findPackageRoot,
  hasDevBackendPart,
  readPackageName,
  resolveDevPluginModule,
} from "./utils/dev-plugin-paths";
import { describeImportError } from "./utils/describe-import-error";

// =============================================================================
// SERVER-LEVEL WEBSOCKET DATA
// =============================================================================

/**
 * Discriminated union for all WebSocket connection types.
 * Signal connections are handled by signal-backend.
 * Plugin WS connections are routed via the generic WebSocket route registry.
 */
type ServerWsData =
  | ({ connectionType: "signal" } & WebSocketData)
  | {
      connectionType: "plugin";
      createdAt: number;
      pluginHandlers: WsConnectionHandlers;
      /** Mutable proxy — patched in open() to the real Bun WS */
      wsProxy: {
        send: (data: string) => void;
        close: (code?: number, reason?: string) => void;
      };
    };
import { PLUGIN_INSTALLED, PLUGIN_DEREGISTERED } from "@checkstack/signal-common/host";
import {
  pluginMetadata as apiDocsMetadata,
  apiDocsAccess,
} from "@checkstack/api-docs-common";

import { cors } from "hono/cors";
import {
  startMetrics,
  stopMetrics,
  registerQueueInstruments,
} from "./instrumentation-sdk";

// Start OpenTelemetry metrics export FIRST (before plugins init / migrations),
// so early queries are counted. No-op unless CHECKSTACK_METRICS_ENABLED is set;
// the exporter runs its own localhost Prometheus server, not an app route.
startMetrics();

// IMPORTANT: TrieRouter (not the default SmartRouter).
// SmartRouter freezes its matcher on the first incoming request — any later
// app.add() throws "Can not add a route since the matcher is already built".
// Plugins register routes asynchronously during init() and at runtime via
// loadSinglePlugin(), so we need an incremental router.
const app = new Hono({ router: new TrieRouter() });
const pluginManager = new PluginManager();

// Registry of plugin-contributed public-host resolvers (custom domains). The
// platform OWNS it and consults it from the host-routing middleware below;
// owning plugins contribute their resolver via `publicHostResolverExtensionPoint`
// (buffered until set, so registration order does not matter).
const publicHostRegistry = createPublicHostRegistry();
pluginManager.registerExtensionPoint({
  ref: publicHostResolverExtensionPoint,
  create: publicHostRegistry.extensionPoint,
}
);

// Same-origin public path prefixes (e.g. `/statuspage/view`) contributed by
// owning plugins. Surfaced to the frontend via `/api/config` + the inlined boot
// blob so the SPA entry loads the LEAN public bundle for these paths instead of
// booting the admin app. The platform never interprets the prefixes.
const publicPathRegistry = createPublicPathRegistry();

// Which INSTANCE this backend runs as. The default instance carries the empty
// namespace; a non-empty `CHECKSTACK_INSTANCE_NAMESPACE` (validated/normalized
// here, failing fast if malformed) marks a secondary instance (e.g. the
// PR-preview instance) that must namespace all shared-infra state. Surfaced to
// the frontend via `/api/config` and registered as `coreServices.instanceRuntime`
// so every plugin can namespace accordingly.
const instanceNamespace = parseInstanceNamespace(
  process.env.CHECKSTACK_INSTANCE_NAMESPACE,
);

pluginManager.registerExtensionPoint({ ref: publicPathExtensionPoint, create: publicPathRegistry.extensionPoint }
);

/** The app's own host (from BASE_URL); requests on it skip host resolution. */
const primaryHost = normalizeHost(
  new URL(process.env.BASE_URL || "http://localhost:3000").host,
);

/**
 * The public surface this request belongs to, or null when no host it names is a
 * configured public domain. Cached, so the config endpoint and SPA fallback can
 * both consult it cheaply.
 */
const matchPublicHost = (c: Context) =>
  matchPublicRequest({
    registry: publicHostRegistry,
    primaryHost,
    header: (name) => c.req.header(name),
  });

/** A proxy may send a comma-list in x-forwarded-*; take the first hop. */
function firstForwardedHop(v: string | undefined): string | undefined {
  return v?.split(",")[0]?.trim();
}

/**
 * The origin of the public domain a request belongs to. The public bundle MUST
 * use it as its API base so every call stays on THIS locked-down origin, never
 * the admin origin.
 */
function publicOrigin({ c, rawHost }: { c: Context; rawHost: string }): string {
  const proto = (firstForwardedHop(c.req.header("x-forwarded-proto")) ?? "https").toLowerCase();
  // Normalize away a REDUNDANT default port so the derived origin is stable
  // across proxy variance (`:443` on https / `:80` on http would otherwise make
  // the bundle's baseUrl differ from the browser origin and re-fire the probe).
  const [hostname, port] = rawHost.split(":");
  const redundantPort =
    (proto === "https" && port === "443") || (proto === "http" && port === "80");
  const host = redundantPort ? (hostname ?? "") : rawHost;
  return `${proto}://${host}`;
}

/**
 * Init lifecycle state.
 *
 * `initialized` flips to true after the entire init() completes (Phases 1-3).
 * It feeds the "core.init" readiness probe consumed by /ready.
 *
 * `initError` is populated when init throws; the process is then exited so
 * the supervisor (docker/k8s) restarts us — we never serve a half-initialized
 * backend.
 *
 * The HTTP request gate does NOT key off these flags directly. It awaits
 * `pluginManager.routesReadyPromise`, which resolves earlier — right after
 * `/api/:pluginId/*` is added to the root router and BEFORE `afterPluginsReady`
 * runs — so cross-plugin RPC calls during plugin boot don't deadlock on
 * themselves.
 */
let initError: Error | undefined;
let initialized = false;

/**
 * Services the graceful shutdown must close, filled in by `init()` as they are
 * created. A shutdown that arrives before a service exists simply skips it.
 */
const shutdownTargets: {
  queueManager?: { shutdown: () => Promise<void> };
  cacheManager?: { shutdown: () => Promise<void> };
  eventBus?: { shutdown: () => Promise<void> };
} = {};

/**
 * Maximum time a request will wait for init to complete before falling back
 * to a 503 Service Unavailable. Without this, a wedged plugin would hang
 * health probes forever.
 */
const READY_WAIT_TIMEOUT_MS = 30_000;

// WebSocket handler instance (initialized during init)
let wsHandler: ReturnType<typeof createWebSocketHandler> | undefined;

// CORS configuration
// - In production: uses BASE_URL
// - In development: allows both backend origin and Vite dev server
const corsOrigin = process.env.BASE_URL || "http://localhost:3000";
const corsOrigins = [corsOrigin];

// Allow Vite dev server in development
if (!process.env.BASE_URL || corsOrigin.includes("localhost")) {
  corsOrigins.push("http://localhost:5173");
}

/**
 * Bounded dynamic CORS origin check. Admits the static allow-list (admin
 * BASE_URL + the Vite dev origin) AND any resolved/configured custom-domain
 * public host, so a request whose Origin is a status-page custom domain is not
 * rejected. The host is attacker-controlled, so resolution stays bounded via the
 * registry's cached, size-capped lookup (never an unbounded per-Origin DB hit),
 * and an unresolved Origin is denied. Non-CORS (same-origin) requests carry no
 * Origin and are unaffected. The decision itself lives in `./public-host/cors`
 * so it is unit-testable and cannot drift from the e2e assertions.
 */
const resolveCorsOrigin = createCorsOriginResolver({
  staticOrigins: corsOrigins,
  primaryHost,
  registry: publicHostRegistry,
});

app.use(
  "*",
  cors({
    origin: (origin) => resolveCorsOrigin(origin),
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["POST", "GET", "PUT", "PATCH", "DELETE", "OPTIONS"],
    exposeHeaders: ["Content-Length"],
    maxAge: 600,
    credentials: true,
  })
);
// Request/response logging through our rootLogger (winston) instead of
// hono/logger which bypasses winston and writes to stdout directly. Goes
// at debug level for healthy responses; warn for 4xx and error for 5xx so
// failures surface even with low verbosity. The 5xx branch additionally
// peeks the response body so the underlying error message lands in the
// log — Hono returns errors as JSON via `c.json({error}, 500)` which the
// default access log strips down to just the status code.
app.use("*", async (c, next) => {
  const start = performance.now();
  const method = c.req.method;
  // A top-level mount that carries a secret in the URL (push-check tokens) is
  // redacted so a token never reaches a log line.
  const path = redactTopLevelPath({ pathname: c.req.path });
  rootLogger.debug(`<-- ${method} ${path}`);
  await next();
  const elapsedMs = (performance.now() - start).toFixed(1);
  const status = c.res.status;
  const line = `--> ${method} ${path} ${status} ${elapsedMs}ms`;

  // A probe that says "not ready yet" is its normal answer during every boot,
  // polled several times a second by orchestrators; what is not ready is logged
  // where it fails.
  const isProbe = path.startsWith("/.checkstack/");

  if (status >= 500 && !isProbe) {
    let body: string | undefined;
    try {
      // Clone so the response stream remains consumable downstream.
      body = await c.res.clone().text();
    } catch {
      // ignore — best-effort body capture only
    }
    rootLogger.error(body ? `${line} — ${body}` : line);
  } else if (status >= 400 && !isProbe) {
    rootLogger.warn(line);
  } else {
    rootLogger.debug(line);
  }
});

// SECURITY: headers for everything outside the API (the API loop below sets its
// own). A custom-domain public host serves only the public surface, which
// customers may embed, so it may be framed.
app.use(
  "*",
  createSecurityHeadersMiddleware({
    isFrameable: async (c) =>
      publicPathRegistry.isFrameable(c.req.path) ||
      Boolean(await matchPublicHost(c)),
  }),
);

// =============================================================================
// PUBLIC CUSTOM-DOMAIN HOST ROUTING
// =============================================================================
//
// A status page (or any plugin-owned public surface) can be served on its own
// host, e.g. `status.acme.com`. On such a host we expose ONLY the public
// surface: the resolver's allow-listed API path(s) plus `/api/config`, the
// public bundle's static assets, and the public bundle itself. EVERYTHING else
// under `/api`, all of `/rest`, and the admin docs are 404'd, and navigational
// routes serve the SEPARATE public bundle (never the admin SPA shell — see the
// SPA fallback below).
//
// TLS for these hosts is terminated at the edge (ingress / on-demand-TLS proxy);
// the on-demand path is gated by `/.well-known/checkstack/authorize-domain`.
//
// Requests on the primary host (and any unknown host) skip resolution entirely,
// so this adds ~one string compare to the hot path; only configured custom
// domains pay for a (cached) lookup.
app.use(
  "*",
  createHostRoutingMiddleware({ registry: publicHostRegistry, primaryHost }),
);

/**
 * On-demand-TLS authorization hook. An edge proxy that issues certificates on
 * demand (Caddy `on_demand_tls` `ask`, Cloudflare for SaaS, a cert-manager
 * automation, ...) calls this to confirm a host is a CONFIGURED public domain
 * BEFORE minting a certificate, so the platform never causes certs to be minted
 * for arbitrary hosts. Returns 200 for the primary host or any resolved public
 * domain, 404 otherwise. Public + unauthenticated; reveals only yes/no for the
 * single queried host.
 */
app.get("/.well-known/checkstack/authorize-domain", async (c) => {
  // The edge usually passes the candidate host as `?domain=`; fall back to the
  // forwarded/real host (not the rewritten upstream Host) for edges that ask
  // via Host only.
  const host =
    normalizeHost(c.req.query("domain")) ?? resolveRequestHost((n) => c.req.header(n));
  if (!host) return c.notFound();
  if (host === primaryHost) return c.text("ok");
  const match = await publicHostRegistry.resolve(host);
  return match ? c.text("ok") : c.notFound();
});

// =============================================================================
// PLATFORM ENDPOINTS — /.checkstack/*
// =============================================================================
//
// All "platform-level" endpoints (probes, future operator hooks) live under
// /.checkstack/* so they are clearly separated from plugin /api/*, runtime
// frontend assets, and the SPA wildcard. The leading dot keeps them out of
// any plugin URL space by construction.
//
// Health & readiness:
//   - registered at module load; bypass the boot gate in `fetch()` so that
//     orchestrators (Kubernetes, docker-compose) can probe a still-booting
//     process.
//   - /.checkstack/health = "process is alive"
//   - /.checkstack/ready  = "plugins initialized and all critical probes pass"

/** Liveness probe — answers as long as the process responds. */
app.get("/.checkstack/health", (c) => c.json({ status: "ok" }));

/**
 * Readiness probe — aggregates plugin-contributed checks.
 * - 503 while init is in flight or has failed
 * - 503 if any critical probe is failing
 * - 200 only when init completed AND all critical probes pass
 */
app.get("/.checkstack/ready", async (c) => {
  // Draining: tell the load balancer to stop routing here before the
  // listener closes.
  if (shutdownCoordinator.isShuttingDown()) {
    return c.json(
      { ready: false, reason: "shutting down", checks: [] },
      503,
      { "Retry-After": "5" },
    );
  }
  if (initError) {
    return c.json(
      { ready: false, error: initError.message, checks: [] },
      503,
      { "Retry-After": "5" },
    );
  }
  if (!initialized) {
    return c.json(
      { ready: false, reason: "initializing", checks: [] },
      503,
      { "Retry-After": "1" },
    );
  }
  const snapshot = await pluginManager.getReadinessRegistry().evaluate();
  return c.json(snapshot, snapshot.ready ? 200 : 503);
});

// SECURITY: standard security headers across all API responses
for (const path of ["/api/*", "/rest/*"]) {
  app.use(path, async (c, next) => {
    await next();
    c.res.headers.set("X-Content-Type-Options", "nosniff");
    c.res.headers.set("X-Frame-Options", "DENY");
    c.res.headers.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    c.res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  });
}

// Request body size. Bun's own limit (`maxRequestBodySize` below) is the host
// CEILING for the few routes that stream a large upload, so EVERY path is
// limited here (see `bodyLimitFor` for how much each one accepts).
app.use(
  "*",
  createBodyLimitMiddleware({
    limitFor: (pathname) => pluginManager.getRequestBodyLimit(pathname),
  }),
);

// Runtime config endpoint - returns BASE_URL for frontend. On a custom-domain
// public host it ALSO returns `publicHost` (the resolver's opaque bootstrap
// hint, e.g. `{ kind: "status-page", slug }`) so the public bundle knows what
// to render without a URL path. This is one of the two endpoints allow-listed
// on a public host.
app.get("/api/config", async (c) => {
  const match = await matchPublicHost(c);
  if (match) {
    // CRITICAL: on a public host the bundle must talk ONLY to this (locked-down)
    // origin. Returning the admin BASE_URL here would point the bundle's RPC
    // client at the unrestricted admin origin and defeat the host allow-list.
    return c.json({
      baseUrl: publicOrigin({ c, rawHost: match.rawHost }),
      publicHost: match.match.bootstrap,
    });
  }
  const baseUrl = process.env.BASE_URL || "http://localhost:3000";
  // On the primary (admin) origin, advertise the public path prefixes so the
  // SPA entry can load the lean public bundle for e.g. `/statuspage/view/:slug`.
  // A non-empty instance namespace is advertised too so the admin SPA can show
  // the "preview instance" banner; the default instance omits it.
  return c.json({
    baseUrl,
    publicPathPrefixes: publicPathRegistry.prefixes(),
    ...(instanceNamespace ? { instanceNamespace } : {}),
  });
});

/**
 * The remote (installed) frontend plugins the host must load over HTTP as
 * Module Federation remotes. Local plugins are bundled and loaded via Vite's
 * glob import, so they are excluded here. Shared by the `/api/plugins` endpoint
 * and the inlined HTML bootstrap (see the SPA fallback below) so both return
 * the exact same list.
 */
const getEnabledRemoteFrontendPlugins = async () => {
  const rows = await db
    .select({
      name: plugins.name,
      path: plugins.path,
      version: plugins.version,
    })
    .from(plugins)
    .where(
      and(
        eq(plugins.enabled, true),
        // A single-package plugin (`type: "plugin"`) ships its frontend as
        // the remote of its `./frontend` entry point.
        inArray(plugins.type, [...FRONTEND_PLUGIN_TYPES]),
        eq(plugins.isUninstallable, true) // Only remote plugins
      )
    );
  // A plugin that does not run on this instance has no frontend here either.
  return rows.flatMap((plugin) => {
    const version = pluginManager.servedVersion(plugin);
    return version === undefined ? [] : [{ ...plugin, version }];
  });
};

app.get("/api/plugins", async (c) => {
  return c.json(await getEnabledRemoteFrontendPlugins());
});

// What this installation is: the release and its plugins, for the About page.
app.get("/api/about", async (c) => {
  const packages = await db
    .select({
      name: plugins.name,
      version: plugins.version,
      type: plugins.type,
      isUninstallable: plugins.isUninstallable,
      metadata: plugins.metadata,
    })
    .from(plugins)
    .where(eq(plugins.enabled, true));
  return c.json(
    aboutInfo({
      packages,
      titles: pluginManager.getPluginTitles(),
      releaseVersion: RELEASE_VERSION,
    }),
  );
});

app.get("/.well-known/jwks.json", async (c) => {
  const { keyStore } = await import("./services/keystore");
  const jwks = await keyStore.getPublicJWKS();
  return c.json(jwks);
});

// Plugin-contributed discovery documents (`RpcService.registerWellKnownHandler`),
// e.g. the OAuth AS / MCP protected-resource metadata that MCP clients fetch
// from the ORIGIN root. Registered after the core well-known routes above (so
// those win) and BEFORE the SPA fallback: an unknown `/.well-known/*` path is a
// clean 404, never the SPA's index.html (a discovery client would otherwise get
// a 200 HTML page it cannot parse instead of a "not supported" signal).
app.all("/.well-known/*", async (c) => {
  const handler = pluginManager.getWellKnownHandler(c.req.path);
  if (!handler) return c.json({ error: "Not Found" }, 404);
  return handler(c.req.raw);
});

// Serve the in-app user guide: the SAME Astro Starlight static build deployed
// to GitHub Pages, mounted same-origin at `/checkstack/*` (the docs build has
// `base: "/checkstack"` and all cross-links are `/checkstack/...`, so it works
// verbatim - no rebuild, no link rewriting). Registered BEFORE the SPA
// catch-all below so doc paths win; gated on the dist existing so a deployment
// without docs degrades gracefully (the path 404s as before). Note: this is
// `/checkstack/*`, distinct from the platform's `/.checkstack/*` (leading dot).
const docsDistPath =
  process.env.CHECKSTACK_DOCS_DIST ??
  path.resolve(import.meta.dir, "../../../docs/dist");
if (fs.existsSync(docsDistPath)) {
  rootLogger.info(`📚 Serving in-app user guide from: ${docsDistPath}`);
  const serveDocsFile = async (c: Context, filePath: string) => {
    const file = Bun.file(filePath);
    const content = await file.arrayBuffer();
    c.header("Content-Type", file.type);
    return c.body(content);
  };
  app.get(`${DOCS_BASE_PATH}/*`, async (c, next) => {
    // Map `/checkstack/<rest>` -> `<docsDist>/<rest>`, resolving a directory or
    // trailing-slash/pretty URL to its `index.html` (Starlight emits
    // `<slug>/index.html`). Fall through on a miss so non-doc `/checkstack/...`
    // paths aren't swallowed.
    const rel = c.req.path.slice(DOCS_BASE_PATH.length).replace(/^\//, "");
    if (rel.includes("..")) return next();

    let filePath = path.join(docsDistPath, rel);
    const isDir =
      rel === "" ||
      rel.endsWith("/") ||
      (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory());
    if (isDir) {
      filePath = path.join(docsDistPath, rel, "index.html");
    } else if (!fs.existsSync(filePath)) {
      // Pretty URL with no trailing slash (e.g. /checkstack/user-guide).
      const asIndex = path.join(docsDistPath, rel, "index.html");
      if (fs.existsSync(asIndex)) filePath = asIndex;
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return serveDocsFile(c, filePath);
    }
    // Unknown `/checkstack/*` path: this namespace IS the docs site (the
    // platform's own endpoints live under `/.checkstack/`, with a dot), so serve
    // Starlight's own 404 page with a real 404 status instead of falling through
    // to the SPA catch-all (which would 200 the app shell for a missing doc).
    const notFoundPage = path.join(docsDistPath, "404.html");
    if (fs.existsSync(notFoundPage)) {
      c.status(404);
      return serveDocsFile(c, notFoundPage);
    }
    return c.text("Not Found", 404);
  });
}

// Production: Serve frontend static files when CHECKSTACK_FRONTEND_DIST is set
// Must be registered at module load time before Hono's router is built
const frontendDistPath = process.env.CHECKSTACK_FRONTEND_DIST;
if (frontendDistPath && fs.existsSync(frontendDistPath)) {
  rootLogger.info(`📦 Serving frontend from: ${frontendDistPath}`);
  /**
   * Serve a root-level static file (e.g. `/favicon.svg`) through Hono's context
   * to preserve headers through middleware: `no-cache` + a content ETag (304 on
   * a matching `If-None-Match`).
   */
  const serveFile = (c: Context, filePath: string) =>
    serveHostFile({ c, filePath });

  /**
   * Serve a bundle's HTML entry with the frontend bootstrap blob inlined.
   *
   * Inlining `config` + `enabledPlugins` (the SAME values `/api/config` and
   * `/api/plugins` return) lets the SPA read them synchronously at boot instead
   * of fetching them serially before first paint. The session is intentionally
   * left out (it stays a better-auth fetch), so this HTML carries no per-user
   * data. It IS per-deployment (the plugin list changes when an operator
   * installs a plugin) and tiny, so it is served `no-cache`: the browser
   * revalidates each load and never shows a stale plugin list, while the hashed
   * `/assets/*` chunks stay immutably cacheable.
   */
  const serveBootstrappedHtml = async (
    c: Context,
    filePath: string,
    publicMatch: Awaited<ReturnType<typeof matchPublicHost>>,
  ) => {
    const html = await Bun.file(filePath).text();
    const config = publicMatch
      ? {
          baseUrl: publicOrigin({ c, rawHost: publicMatch.rawHost }),
          publicHost: publicMatch.match.bootstrap,
        }
      : {
          baseUrl: process.env.BASE_URL || "http://localhost:3000",
          publicPathPrefixes: publicPathRegistry.prefixes(),
          ...(instanceNamespace ? { instanceNamespace } : {}),
        };
    // The public bundle loads no host plugins, so it never needs the list.
    const enabledPlugins = publicMatch
      ? []
      : await getEnabledRemoteFrontendPlugins();
    // ETag of the FINAL injected bytes (per-deployment plugin list included), so
    // a revalidation is a 304 only while the page would be byte-identical.
    const injected = injectBootstrap({
      html,
      bootstrap: { config, enabledPlugins },
    });
    return respondCacheable({
      c,
      body: injected,
      contentType: "text/html; charset=UTF-8",
      cacheControl: REVALIDATE_CACHE_CONTROL,
      etag: strongEtag({ bytes: new TextEncoder().encode(injected) }),
    });
  };

  // Serve static assets (JS, CSS, images, etc.)
  // Fall through to next() on miss so plugin-asset routes (registered later
  // during init at /assets/plugins/:pluginName/*) get a chance to match.
  app.get("/assets/*", createHostAssetHandler({ frontendDistPath }));

  // Serve root-level static files (e.g., /favicon.svg) from the dist directory
  // before the SPA fallback, so they don't get caught by the index.html handler
  app.get("*", async (c, next) => {
    // Skip API and WebSocket routes - let them pass through to actual handlers.
    // The trailing slash matters: `/api-docs` is a frontend route and must hit
    // the SPA fallback below, while `/api/...` and `/rest/...` go to backend
    // handlers (oRPC RPC + OpenAPI REST mounts).
    const apiPath =
      c.req.path.startsWith("/api/") || c.req.path.startsWith("/rest/");
    // Runtime frontend-plugin assets are served by the `/assets/plugins/*`
    // route registered later during init. Defer to it here, otherwise this SPA
    // fallback would return index.html for a plugin's mf-manifest.json /
    // remoteEntry.js and the Module Federation runtime would fail (#RUNTIME-003).
    if (apiPath || c.req.path.startsWith("/assets/plugins/")) {
      return next();
    }

    // On a custom-domain public host we serve the SEPARATE public bundle and
    // NEVER the admin SPA shell (the host middleware already 404'd /api, /rest,
    // and docs). Resolve once here, for both the direct-file guard and the
    // fallback below.
    const publicMatch = await matchPublicHost(c);
    const indexFile = publicMatch ? "public.html" : "index.html";

    // Check if the request maps to an actual file in the dist root
    // (e.g., /favicon.svg -> dist/favicon.svg). Never serve a bundle HTML entry
    // by path here — that is the host-dependent fallback's job, so a public host
    // cannot fetch the admin `index.html` directly.
    const reqPath = c.req.path.slice(1); // Remove leading "/"
    const isBundleHtml = reqPath === "index.html" || reqPath === "public.html";
    if (reqPath && !isBundleHtml && !reqPath.includes("..")) {
      const staticFilePath = path.join(frontendDistPath, reqPath);
      // Only serve if it's a file (not a directory) and exists
      if (fs.existsSync(staticFilePath) && fs.statSync(staticFilePath).isFile()) {
        return serveFile(c, staticFilePath);
      }
    }

    // SPA fallback: serve the host-appropriate bundle for all remaining
    // non-API routes. On a public host whose public bundle is missing (e.g. an
    // older dist), fail safe with 404 rather than leaking the admin shell.
    const indexPath = path.join(frontendDistPath, indexFile);
    if (fs.existsSync(indexPath)) {
      return serveBootstrappedHtml(c, indexPath, publicMatch);
    }
    return c.notFound();
  });
}

const init = async () => {
  rootLogger.info("🚀 Starting Checkstack Core...");

  // Warn (never refuse) when production runs on placeholder / weak secrets.
  if (process.env.NODE_ENV === "production") {
    for (const warning of detectInsecureDefaults({ env: process.env })) {
      rootLogger.warn(`⚠️  SECURITY WARNING: ${warning}`);
    }
  }

  // 1. Run Core Migrations
  rootLogger.info("🔄 Running core migrations...");
  try {
    // Serialized across pods: N pods starting at once must not race the same
    // pending migration (see run-core-migrations.ts).
    await runCoreMigrations({
      pool: adminPool,
      // Use import.meta.dir to find migrations relative to this file (works in Docker)
      migrationsFolder: path.join(import.meta.dir, "..", "drizzle"),
    });
    rootLogger.info("✅ Core migrations applied.");
    await checkSessionTimeZone({ client: adminPool, logger: rootLogger });
  } catch (error) {
    throw new Error("❌ Failed to apply core migrations", {
      cause: error,
    });
  }

  // 1.5. Ensure JWKS signing keys exist
  rootLogger.info("🔑 Ensuring JWKS signing keys...");
  const { keyStore } = await import("./services/keystore");
  await keyStore.getSigningKey(); // This triggers generation if missing

  // 1.6. Create backend-scoped ConfigService for core services
  const { ConfigServiceImpl } = await import("./services/config-service");
  const configService = new ConfigServiceImpl(
    "backend",
    db,
    rootLogger.child({ plugin: "backend" }),
  );

  // 1.65. Register the instance runtime so plugins can namespace shared-infra
  // state (redis/BullMQ key prefixes, shared cache prefixes, consumer groups).
  // Registered BEFORE the queue/cache services so those can resolve it at init.
  pluginManager.registerService({
    ref: coreServices.instanceRuntime,
    impl: createInstanceRuntime({ namespace: instanceNamespace }),
  }
  );
  // 1.66. Read-only platform facts (release version, loaded plugins) for
  // platform plugins that cannot import this package (usage reporting).
  pluginManager.registerService({
    ref: coreServices.platformInfo,
    impl: {
    releaseVersion: RELEASE_VERSION,
    listLoadedPlugins: async () => {
      const rows = await db
        .select({
          name: plugins.name,
          type: plugins.type,
          source: plugins.source,
        })
        .from(plugins)
        .where(
          and(
            eq(plugins.enabled, true),
            inArray(plugins.type, ["backend", "frontend", "plugin"]),
          ),
        );
      return rows.map((row) => ({
        name: row.name,
        // A single-package plugin counts as a backend plugin (it has one).
        type: row.type === "frontend" ? ("frontend" as const) : ("backend" as const),
        firstParty: row.name.startsWith("@checkstack/") && row.source === null,
      }));
    },
  },
  });

  if (instanceNamespace) {
    rootLogger.info(
      `🔀 Running as secondary instance "${instanceNamespace}"; shared infrastructure is namespaced.`,
    );
  }

  // 1.7. Register Queue Services
  rootLogger.debug("Registering queue services...");
  const queueRegistry = new QueuePluginRegistryImpl();
  const queueManager = new QueueManagerImpl(
    queueRegistry,
    configService,
    rootLogger,
    new SkippedJobsRecorder({
      store: createPostgresSkippedJobsStore({ db }),
      logger: rootLogger,
    }),
    createAdvisoryLockService(lockPool),
  );
  pluginManager.registerExtensionPoint({
    ref: queueBackendExtensionPoint,
    create: ({ plugin: owner }) => ({
    register: (plugin) => queueRegistry.register({ plugin, owner }),
  }),
  });
  pluginManager.registerService({ ref: coreServices.queueManager, impl: queueManager });
  shutdownTargets.queueManager = queueManager;

  // Backlog gauge: now that the QueueManager exists, expose queue pending/
  // processing depth on the metrics endpoint (no-op unless metrics are enabled).
  registerQueueInstruments({ queueManager });

  // 1.8. Register Cache Services
  rootLogger.debug("Registering cache services...");
  const cacheRegistry = new CachePluginRegistryImpl();
  const cacheManager = new CacheManagerImpl(
    cacheRegistry,
    configService,
    rootLogger,
    createAdvisoryLockService(lockPool),
  );
  pluginManager.registerExtensionPoint({
    ref: cacheBackendExtensionPoint,
    create: ({ plugin: owner }) => ({
    register: (plugin) => cacheRegistry.register({ plugin, owner }),
  }),
  });
  pluginManager.registerService({ ref: coreServices.cacheManager, impl: cacheManager });
  shutdownTargets.cacheManager = cacheManager;

  // 1.9. Register Plugin Install Services (artifact store + installer registry)
  rootLogger.debug("Registering plugin install services...");
  const runtimePluginsDir = resolveRuntimePluginsDir({
    env: process.env,
    cwd: process.cwd(),
  });
  fs.mkdirSync(runtimePluginsDir, { recursive: true });
  const pluginArtifactStore = new PostgresPluginArtifactStore(db);
  const pluginInstallerRegistry = new DefaultPluginInstallerRegistry({
    runtimeDir: runtimePluginsDir,
    artifactStore: pluginArtifactStore,
  });
  pluginManager.registerService({ ref: hostServices.pluginArtifactStore, impl: pluginArtifactStore }
  );
  pluginManager.registerService({ ref: hostServices.pluginInstallerRegistry, impl: pluginInstallerRegistry }
  );
  // Plugins contribute install sources (shown as tabs in the install UI).
  // The extension point hands over a qualified id (`<pluginId>.<id>`); the entry leaves with the
  // plugin on uninstall (owned registry).
  pluginManager.registerExtensionPoint({
    ref: pluginInstallerExtensionPoint,
    create: ({ plugin }) => ({
      register: (installer) => {
        pluginInstallerRegistry.register({
          owner: plugin,
          installer: {
            id: installer.id,
            label: installer.label,
            description: installer.description,
            input: installer.input,
            fields: installer.fields,
            fetchTarball: (source) => installer.fetchTarball(source),
            installFromArtifact: (input) => installer.installFromArtifact(input),
          },
        });
      },
    }),
  });
  // Names this process in the plugin events and in the shared record of which
  // instance runs what. New on every start: a restarted process has to load its
  // plugins again, so it is another instance.
  const instanceId = randomUUID();
  const eventRecorder = new PluginEventRecorder(db, instanceId);
  pluginManager.setEventRecorder(eventRecorder);
  pluginManager.enableRuntimePlugins({
    runtimeDir: runtimePluginsDir,
    states: createPluginInstanceStates({ db, instanceId }),
  });

  // Tarball-upload endpoint backing the install UI's "Tarball Upload" tab.
  //
  // The user uploads a `.tgz` produced by `bunx @checkstack/scripts plugin-pack`
  // (single-package or `--bundle` mode). We peek the bytes to derive the
  // primary `(name, version)`, persist the artifact to plugin_artifacts, and
  // return the `artifactId`. The frontend then submits a `PluginSource` of
  // type "tarball" with that id to `previewInstall` / `install`.
  //
  // We deliberately keep this as a plain Hono route (not an oRPC procedure)
  // because oRPC contracts are JSON-only — multipart bodies can't be
  // expressed there. Auth + access are enforced manually below using the
  // same access service the rest of the platform uses.
  app.post("/api/pluginmanager/upload-tarball", async (c) => {
    const authService = await pluginManager.getService(coreServices.auth);
    if (!authService) {
      return c.json({ error: "Auth service not available" }, 503);
    }
    const user = await authService.authenticate(c.req.raw);
    if (!user || user.type === "service") {
      return c.json({ error: "Authentication required" }, 401);
    }
    const requiredAccess = `${pluginManagerMetadata.pluginId}.${pluginManagerAccess.manage.id}`;
    const accessRules = (
      "accessRules" in user ? user.accessRules : []
    ) as string[];
    const anonymous = await authService.getAnonymousAccessRules();
    // `enrichUser` collapses the admin role to the `"*"` wildcard (it never
    // materializes every individual rule id), so an admin's `accessRules` is
    // just `["*"]`. Honor that wildcard the same way the autoAuthMiddleware
    // and oRPC procedures do (see auth-backend router.ts) - a bare
    // `includes(requiredAccess)` would 403 every admin on this hand-rolled
    // multipart route.
    if (
      !mayWriteOnRoute({
        user,
        granted: [...accessRules, ...anonymous],
        rule: requiredAccess,
      })
    ) {
      return c.json({ error: "Access denied" }, 403);
    }

    const formData = await c.req.formData();
    const file = formData.get("file");
    if (!file || typeof file === "string") {
      return c.json({ error: "Choose a plugin file." }, 400);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength === 0) {
      return c.json({ error: "This file is empty." }, 400);
    }
    if (bytes.byteLength > MAX_TARBALL_SIZE_BYTES) {
      return c.json(
        {
          error: `This file is too large. A plugin can have up to ${Math.floor(MAX_TARBALL_SIZE_BYTES / 1024 / 1024)} MB.`,
        },
        413,
      );
    }

    // Derive (name, version) by peeking the tarball. For bundle tarballs,
    // use the primary's manifest entry; for single packages, the embedded
    // package.json. Validation happens here too — a malformed tarball is
    // rejected before any DB write.
    let pluginName: string;
    let version: string;
    try {
      const bundle = await tryExtractBundle(bytes);
      if (bundle) {
        pluginName = bundle.manifest.primary;
        const primaryEntry = bundle.manifest.packages.find(
          (p) => p.name === bundle.manifest.primary,
        );
        if (!primaryEntry) {
          return c.json(
            { error: `This plugin file is damaged: it does not contain '${pluginName}'. Pack the plugin again.` },
            400,
          );
        }
        version = primaryEntry.version;
      } else {
        const meta = await extractPackageJson(bytes);
        pluginName = meta.name;
        version = meta.version;
      }
    } catch (error) {
      return c.json(
        { error: `This is not a plugin file: ${extractErrorMessage(error)}` },
        400,
      );
    }

    const { artifactId, contentHash } = await pluginArtifactStore.storeUpload({
      version,
      tarball: bytes,
    });

    rootLogger.info(
      `📦 Tarball uploaded: ${pluginName}@${version} (artifactId=${artifactId}, ${countLabel({ count: bytes.byteLength, singular: "byte" })})`,
    );

    return c.json({
      artifactId,
      pluginName,
      version,
      contentHash,
      sizeBytes: bytes.byteLength,
    });
  });

  // Serve static assets for runtime frontend plugins (built Module Federation
  // remotes). The plugin is served under its package name, which may be SCOPED
  // (e.g. /assets/plugins/@scope/name/mf-manifest.json) — so a single-segment
  // `:pluginName` route can't capture it. Use a catch-all and split the package
  // name (two segments when it starts with `@`) from the asset path.
  // e.g. /assets/plugins/@acme/widget-frontend/mf-manifest.json ->
  //      runtime_plugins/node_modules/@acme/widget-frontend/dist/mf-manifest.json
  // The `plugins` row behind every asset request lives on the SHARED platform
  // cache (never a pod-local map); install / update / uninstall delete it for
  // every pod (see the lifecycle subscriptions below).
  const pluginAssetCache = createScopedCache({
    pluginId: "core.plugin-assets",
    provider: cacheManager.getProvider(),
  });
  const lookupPluginAsset = createCachedPluginAssetLookup({
    cache: pluginAssetCache,
    load: async ({ name }) => {
      const [row] = await db.select().from(plugins).where(eq(plugins.name, name));
      return row
        ? {
            type: row.type,
            version: row.version,
            path: row.path,
            isUninstallable: row.isUninstallable,
          }
        : undefined;
    },
  });
  app.use("/assets/plugins/*", async (c, next) => {
    // `/assets/plugins/<package>[/@<version>]/<file>`; see `pluginAssetBase`.
    const parsed = parsePluginAssetPath({ requestPath: c.req.path });
    if (!parsed) return next();
    const response = await servePluginAsset({
      c,
      record: localPluginAssetRecord({
        name: parsed.packageName,
        record: await lookupPluginAsset({ name: parsed.packageName }),
        servedVersion: (args) => pluginManager.servedVersion(args),
        packageDir: () =>
          runtimePackageDir({
            runtimeDir: runtimePluginsDir,
            packageName: parsed.packageName,
          }),
      }),
      requestedVersion: parsed.version,
      assetPath: parsed.assetPath,
      hasFrontendPart,
    });
    return response ?? next();
  });

  // 2. Initialize Signal Service (before plugins so they can use it)
  // SignalService requires EventBus which is a lazy factory depending on QueueManager
  rootLogger.debug("Initializing signal service...");
  const eventBus = await pluginManager.getService(hostServices.eventBus);
  shutdownTargets.eventBus = eventBus;
  if (!eventBus) {
    throw new Error("EventBus not available - required for SignalService");
  }
  const signalService = new SignalServiceImpl(
    eventBus,
    rootLogger.child({ service: "SignalService" })
  );
  pluginManager.registerService({ ref: coreServices.signalService, impl: signalService });

  // 2.5. Register OpenAPI endpoint BEFORE plugins load
  // Must be registered before /api/:pluginId/* catch-all route
  const authService = await pluginManager.getService(coreServices.auth);
  if (authService) {
    const { createOpenApiHandler } = await import("./openapi-router");
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const openApiHandler = createOpenApiHandler({
      pluginManager,
      authService,
      baseUrl,
      requiredAccessRule: `${apiDocsMetadata.pluginId}.${apiDocsAccess.view.id}`,
    });
    app.get("/api/openapi.json", async (c) => {
      const response = await openApiHandler(c.req.raw);
      return c.newResponse(response.body, response);
    });
    rootLogger.debug("OpenAPI endpoint registered at /api/openapi.json");
  } else {
    rootLogger.warn(
      "AuthService not available, OpenAPI endpoint will not be registered"
    );
  }

  // 3. Load Plugins
  //
  // Dev-server mode (entered via `bunx @checkstack/scripts dev` from a
  // plugin author's repo). Two env vars control it:
  //
  //   - CHECKSTACK_DEV_PLUGIN_PATH: absolute path to a plugin module's
  //     directory whose `default` export is the BackendPlugin to load.
  //     When set, filesystem discovery is skipped: this plugin loads next to
  //     the platform plugins in CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS. Lets a
  //     plugin author iterate without a workspace checkout.
  //   - CHECKSTACK_DEV_AUTH=true: registers a synthetic auth service that
  //     auto-grants every access rule. Skips login flow entirely. Strictly
  //     refused on a known-prod NODE_ENV value to make accidental misuse
  //     loud.
  const devPluginPath = process.env.CHECKSTACK_DEV_PLUGIN_PATH;
  const devAuth = process.env.CHECKSTACK_DEV_AUTH === "true";
  if (devAuth) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "CHECKSTACK_DEV_AUTH=true is refused when NODE_ENV=production. " +
          "Dev auth bypasses every access guard and must never run in prod.",
      );
    }
    rootLogger.warn(
      "🛠 Dev auth ENABLED — the default persona is granted every access rule. Do NOT use in production.",
    );
    // Register the dev auth service as a FACTORY, not a plain instance.
    // `registerCoreServices` already registered the real (token/strategy-
    // based) auth as a factory for `coreServices.auth`, and
    // `ServiceRegistry.get()` resolves factories BEFORE instances — so a
    // plain `registerService(coreServices.auth, devAuthService)` would be
    // shadowed by the production factory and the dev bypass would never take
    // effect (every plugin API request would 401 with "Authentication
    // required"). Registering the dev auth as a factory makes `get()` reach
    // it. This stays entirely inside the dev-flag-gated path: the production
    // auth factory is left in place and untouched whenever CHECKSTACK_DEV_AUTH
    // is not set.
    // Scoped per plugin (like the production auth factory) so each plugin's
    // S2S credentials are minted as `{ service: <its pluginId> }`.
    //
    // The dev auth WRAPS the production factory it replaces: non-admin dev
    // personas (`--as editor|viewer|guest`) are authorized by the real auth
    // service, so only the admin persona is synthetic.
    const registry = pluginManager.getRegistry();
    const productionAuthFactory = registry.getFactory(coreServices.auth);
    if (!productionAuthFactory) {
      throw new Error(
        "CHECKSTACK_DEV_AUTH needs the core auth factory to be registered first.",
      );
    }
    const personaEnv = devPersonaSchema.safeParse(
      process.env[DEV_PERSONA_ENV] ?? DEFAULT_DEV_PERSONA,
    );
    if (!personaEnv.success) {
      throw new Error(
        `${DEV_PERSONA_ENV} must be one of: ${DEV_PERSONAS.join(", ")}.`,
      );
    }
    rootLogger.warn(`🛠 Dev persona: ${personaEnv.data}`);
    registry.registerFactory(coreServices.auth, async (metadata) =>
      createDevAuthService({
        getAllAccessRules: () => pluginManager.getAllAccessRules(),
        productionAuth: await productionAuthFactory(metadata),
        persona: personaEnv.data,
      }),
    );
  }

  const manualPlugins: BackendPlugin[] = [];
  // Maps a manually-loaded plugin's id to its on-disk dir so the loader can
  // run its Drizzle migrations (in `<dir>/drizzle`). Without this, manual
  // plugins get `pluginPath: ""` and their migrations are skipped — which is
  // why a freshly-scaffolded plugin booted with no `items` table.
  const manualPluginPaths = new Map<string, string>();
  if (devPluginPath) {
    rootLogger.info(`🛠 Dev mode — loading plugin from ${devPluginPath}`);

    // The platform plugins the dev command resolved: every built-in backend
    // plus what the plugin itself depends on.
    const extraPathsRaw = process.env.CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS;
    const extraPaths: string[] = extraPathsRaw ? JSON.parse(extraPathsRaw) : [];
    for (const extra of extraPaths) {
      try {
        const mod = await import(extra);
        const exp = mod.default as BackendPlugin | undefined;
        if (!exp || typeof exp.register !== "function") {
          throw noBackendExportError({ backendPlugin: exp, pluginPath: extra });
        }
        manualPlugins.push(exp);
        // Run its migrations too: a fresh database (the embedded one) has none
        // of the co-loaded plugins' tables otherwise.
        const root = findPackageRoot({ modulePath: extra });
        if (root) manualPluginPaths.set(exp.metadata.pluginId, root);
      } catch (error) {
        throw pluginError({
          code: pluginErrorCodeOf(error) ?? "CSP102",
          message: `Failed to import the platform plugin at ${extra}:\n${describeImportError({ error })}`,
          cause: error,
        });
      }
    }

    // Plugin under dev loads last; the platform's pendingInits topo-sort
    // takes care of actual init order, but importing it last makes the
    // boot log easier to read. A plugin that is only a frontend has nothing to
    // load here: the platform runs next to it.
    if (hasDevBackendPart({ pluginDir: devPluginPath })) {
      let pluginModule: { default?: BackendPlugin };
      try {
        pluginModule = await import(
          resolveDevPluginModule({ pluginDir: devPluginPath })
        );
      } catch (error) {
        throw pluginError({
          code: pluginErrorCodeOf(error) ?? "CSP102",
          message: `Failed to import the plugin at ${devPluginPath}:\n${describeImportError({ error })}`,
          cause: error,
        });
      }
      const pluginExport = pluginModule.default;
      if (!pluginExport || typeof pluginExport.register !== "function") {
        throw noBackendExportError({
          backendPlugin: pluginExport,
          pluginPath: devPluginPath,
        });
      }
      manualPlugins.push(pluginExport);
      // `CHECKSTACK_DEV_PLUGIN_PATH` is the plugin's repo dir (the dev server
      // sets it to the plugin cwd), so its migrations live at `<dir>/drizzle`.
      manualPluginPaths.set(pluginExport.metadata.pluginId, devPluginPath);
      // An installed third-party plugin never resolves a host service, so the
      // same code must fail here, not first on a real instance.
      const packageName = readPackageName({ packageDir: devPluginPath });
      if (!packageName || !isFirstPartyPackage({ name: packageName })) {
        pluginManager.getRegistry().denyHostServices({
          pluginId: pluginExport.metadata.pluginId,
        });
      }
    }
  }

  // Register the plugin-manager's core access rules + metadata BEFORE
  // loadPlugins. The auth-backend's full access-rule sync to the DB runs in
  // `afterPluginsReady`, which fires *inside* loadPlugins and reads
  // `pluginManager.getAllAccessRules()` at that moment. Registering these
  // core rules after loadPlugins (where the router is wired up below) would
  // miss that sync entirely, so the admin role would never be granted
  // `pluginmanager.plugin.manage` and the install endpoints would 403 even
  // for operators. The ids land prefixed as e.g. `pluginmanager.plugin.manage`.
  pluginManager.registerCoreAccessRules(
    pluginManagerMetadata.pluginId,
    flattenAccessRules(pluginManagerAccess),
  );
  pluginManager.registerCorePluginMetadata(pluginManagerMetadata);
  // Its capabilities likewise (roles and presets are built from the
  // capability registry, which only plugins populate on their own).
  pluginManager.registerCoreCapabilities(
    pluginManagerMetadata.pluginId,
    Object.values(pluginmanagerCapabilities),
  );

  pluginManager
    .getExtensionPoint({ ref: upgradeNoticeExtensionPoint, plugin: pluginManagerMetadata })
    .register(
      incompatiblePluginsNotice({
        hasIncompatiblePlugins: () => pluginManager.hasIncompatiblePlugins(),
      }),
    );

  // Which queue backend is active must be known BEFORE plugins load: they create
  // their queues, consumers and schedules while they load.
  rootLogger.info("📋 Loading queue configuration...");
  await queueManager.loadConfiguration();
  // The same for the cache, which plugins use while they load.
  await cacheManager.loadSelection();

  await pluginManager.loadPlugins(app, manualPlugins, {
    skipDiscovery: !!devPluginPath,
    manualPluginPaths,
    // Every cache backend has registered. The selected one serves since its
    // plugin's `init`; if it never came, say so before `afterPluginsReady`.
    onPluginsInitialized: async () => {
      rootLogger.info("Loading cache configuration...");
      await cacheManager.loadConfiguration();
    },
  });

  // 4. Wire up auth client for access-based signal filtering
  // This must happen AFTER plugins load so auth-backend is available
  const rpcClient = await pluginManager.getService(coreServices.rpcClient);
  if (rpcClient) {
    const { AuthApi } = await import("@checkstack/auth-common");
    const authClient = rpcClient.forPlugin(AuthApi);
    signalService.setAuthClient(authClient);
    rootLogger.debug(
      "SignalService: Auth client configured for access filtering"
    );
  } else {
    rootLogger.warn(
      "SignalService: RpcClient not available, sendToAuthorizedUsers will be disabled"
    );
  }

  // 4.5. Register the plugin-manager admin router (core router, not a regular
  // plugin). Its access rules + metadata were registered before loadPlugins
  // above so the auth-backend full sync picks them up; here we only wire the
  // router now that plugin services are available.
  const pluginManagerRouter = createPluginManagerRouter({
    db,
    pluginManager,
    registry: pluginManager.getRegistry(),
    eventRecorder,
    workspaceRoot: path.resolve(import.meta.dir, "..", "..", ".."),
    runtimeDir: runtimePluginsDir,
  });
  pluginManager.registerCoreRouter(
    pluginManagerMetadata.pluginId,
    pluginManagerRouter,
  );
  setPluginLegacyApi({
    pluginId: pluginManagerMetadata.pluginId,
    legacyApi: { events: legacyRename({ to: "listEvents" }) },
  });

  // 5. Setup lifecycle listeners for multi-instance coordination
  await pluginManager.setupLifecycleListeners();

  // 7. Start config polling for multi-instance coordination
  queueManager.startPolling(5000);
  queueManager.startScheduleWatch();

  // 8. The cache backend already serves.
  // Follow backend switches made on other pods (the pointer is shared).
  cacheManager.startPolling(5000);

  // 8b. Core-owned scheduled jobs (once per cluster per tick).
  const coreJobs = createPluginJobs({
    pluginId: "core",
    queueManager,
    getLogger: async () => rootLogger.child({ plugin: "core" }),
  });
  coreJobs.registerJob(
    verificationSweepJob({
      getService: pluginManager.getVerificationService,
    }),
  );
  await coreJobs.activate();

  // 9. Setup plugin lifecycle signal broadcasting to frontend
  // Only packages that are a runtime frontend remote (`frontend` or
  // single-package `plugin`, per the shared `plugins` row) reach the browser,
  // identified by package name: the hook carries `hasFrontendRemote`, computed
  // from the row, never from a name suffix or pod-local state.
  await eventBus.subscribe({
    pluginId: "core",
    hook: coreHooks.pluginInstalled,
    listener: async ({ packageName, version, hasFrontendRemote }) => {
      await invalidatePluginAssetRecord({
        cache: pluginAssetCache,
        name: packageName,
      });
      const signal = frontendSignalForHook({
        kind: "installed",
        packageName,
        hasFrontendRemote,
      });
      if (!signal) {
        rootLogger.debug(
          `Skipping PLUGIN_INSTALLED signal for package without a frontend remote: ${packageName}`,
        );
        return;
      }
      rootLogger.debug(
        `Broadcasting PLUGIN_INSTALLED signal for: ${packageName}`,
      );
      await signalService.broadcast({
        signal: PLUGIN_INSTALLED,
        payload: {
          packageName: signal.packageName,
          version,
        },
      });
    },
    options: { mode: "work-queue", workerGroup: "frontend-signal-installed", staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS },
  });
  await eventBus.subscribe({
    pluginId: "core",
    hook: coreHooks.pluginDeregistered,
    listener: async ({ packageName, hasFrontendRemote }) => {
      await invalidatePluginAssetRecord({
        cache: pluginAssetCache,
        name: packageName,
      });
      const signal = frontendSignalForHook({
        kind: "deregistered",
        packageName,
        hasFrontendRemote,
      });
      if (!signal) {
        rootLogger.debug(
          `Skipping PLUGIN_DEREGISTERED signal for package without a frontend remote: ${packageName}`,
        );
        return;
      }
      rootLogger.debug(
        `Broadcasting PLUGIN_DEREGISTERED signal for: ${packageName}`,
      );
      await signalService.broadcast({
        signal: PLUGIN_DEREGISTERED,
        payload: {
          packageName: signal.packageName,
        },
      });
    },
    options: {
      mode: "work-queue",
      workerGroup: "frontend-signal-deregistered",
      staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
    },
  });

  // The anonymous access-rules cache now lives on the shared platform cache
  // (auth-backend's scope); auth-backend DELETES the entry cluster-wide when the
  // anonymous role changes, so there is no per-pod cache to broadcast to. The
  // prior broadcast subscriber + `coreHooks.anonymousAccessRulesInvalidated`
  // hook were removed.

  // 11. Create WebSocket handler for realtime signals
  wsHandler = createWebSocketHandler({
    eventBus,
    logger: rootLogger.child({ service: "WebSocket" }),
    // Anonymous sockets only get broadcasts whose declared rule the Anonymous
    // role holds (served from the shared platform cache, 60s TTL).
    getAnonymousAccessRules: async () => {
      const authService = await pluginManager.getService(coreServices.auth);
      return authService ? authService.getAnonymousAccessRules() : [];
    },
    resolveUserId: resolveSignalUserId,
  });

  // Register the core "init" readiness probe. Plugin-contributed probes are
  // additive — see hostServices.readinessRegistry for the plugin-facing API.
  pluginManager.getReadinessRegistry().register({
    owner: { pluginId: "core" },
    check: {
      name: "core.init",
      label: "Platform initialization has finished",
      critical: true,
      check: async () => ({ ok: initialized, message: initialized ? undefined : "init not complete" }),
    },
  });

  pluginManager.getReadinessRegistry().register({
    owner: { pluginId: "core" },
    check: {
      name: "core.queue",
      label: "The queues of this instance are running",
      critical: true,
      check: async () => {
        const failure = queueManager.getStartFailure();
        return { ok: failure === undefined, message: failure };
      },
    },
  });

  rootLogger.info("✅ Checkstack Core initialized.");
};

/**
 * Fire-and-forget init. We deliberately don't `await` at the top level so the
 * server can answer /health and /ready while plugins are still loading;
 * non-bypass requests are gated via `waitForRoutesReady()` below.
 */
// eslint-disable-next-line unicorn/prefer-top-level-await -- intentionally non-blocking; gates handled in waitForRoutesReady()
void (async () => {
  try {
    await init();
    initialized = true;
  } catch (error: unknown) {
    initError = new Error(extractErrorMessage(error, "init failed"));
    // Log the FULL cause chain plus an actionable hint. The outer message is
    // usually a wrapper ("Failed to apply core migrations"); the real reason
    // (connection refused, bad password, ...) lives in `cause`. The 503 body
    // below keeps only the outer message so DB details never leak over HTTP.
    const description = describeStartupError({
      error,
      databaseUrl: process.env.DATABASE_URL,
    });
    rootLogger.error(
      `❌ FATAL: Checkstack Core init failed; the process will exit so the supervisor can restart it.\n${formatStartupError({ description })}`,
    );
    // Give the logger one tick to flush, then exit so docker/k8s restarts us.
    // A half-initialized backend silently serves broken state — restart is
    // strictly better than continuing. We disable the no-process-exit rule
    // because this IS the canonical fail-fast pattern for a long-running
    // server entrypoint.
    setTimeout(() => {
      // eslint-disable-next-line unicorn/no-process-exit -- intentional fail-fast on init failure
      process.exit(1);
    }, 50);
  }
})();

/**
 * Paths that bypass the boot gate. Platform endpoints under /.checkstack/*
 * MUST be reachable while the backend is still booting so orchestrators can
 * probe it. Everything else waits until plugin routes are registered.
 */
const BOOT_BYPASS_PREFIX = "/.checkstack/";

/**
 * Wait until plugin RPC routes are registered on the root router (resolved
 * inside `loadPlugins` BEFORE Phase 2 / `afterPluginsReady`). Returns:
 *   - undefined when routes are ready → caller should proceed to Hono.
 *   - a 503 Response when init failed or the wait timed out.
 *
 * Why this gate, and why at this specific point:
 *   - Earlier (before /api/:pluginId/* is added), an incoming request would
 *     short-circuit through the SPA wildcard or 404 because the plugin route
 *     simply doesn't exist yet on the router.
 *   - Later (after full init), self-referencing RPC calls made from
 *     `afterPluginsReady` would deadlock waiting for init to complete — so
 *     we MUST open the gate before Phase 3 runs.
 *   - `loadPlugins()` resolves `routesReadyPromise` immediately after
 *     `registerApiRoute()`, which is the earliest point both conditions hold.
 */
async function waitForRoutesReady(): Promise<Response | undefined> {
  if (initError) {
    return Response.json(
      { error: "Backend init failed", message: initError.message },
      { status: 503, headers: { "Retry-After": "5" } },
    );
  }
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  // pluginManager.routesReadyPromise resolves from inside loadPlugins; it
  // never rejects. The init catch handler logs + process.exit's separately.
  const timedOut = await Promise.race([
    pluginManager.routesReadyPromise.then(() => false),
    new Promise<true>((resolve) => {
      timeoutHandle = setTimeout(() => resolve(true), READY_WAIT_TIMEOUT_MS);
    }),
  ]);
  if (timeoutHandle) clearTimeout(timeoutHandle);
  if (timedOut) {
    return Response.json(
      { error: "Backend not ready", message: "boot timeout" },
      { status: 503, headers: { "Retry-After": "5" } },
    );
  }
  // Re-read after await — init may have rejected while we were waiting.
  const errAfter = initError as Error | undefined;
  if (errAfter) {
    return Response.json(
      { error: "Backend init failed", message: errAfter.message },
      { status: 503, headers: { "Retry-After": "5" } },
    );
  }
  return undefined;
}

/** The signed-in person behind a request; only they have a private channel. */
async function resolveSignalUserId(request: Request): Promise<string | undefined> {
  const authService = await pluginManager.getService(coreServices.auth);
  const user = await authService?.authenticate(request);
  return privateChannelUserId({ user });
}

// Custom fetch handler that handles WebSocket upgrades
const fetch = async (
  req: Request,
  server: Server<ServerWsData>
): Promise<Response | undefined> => {
  const url = new URL(req.url);
  stampPeerIp({ headers: req.headers, peerIp: server.requestIP(req)?.address });

  // Platform endpoints (/.checkstack/*) bypass the boot gate so orchestrators
  // can poll a booting process. Everything else waits until plugin routes
  // are registered on the root router (resolved before Phase 2 init runs).
  if (!url.pathname.startsWith(BOOT_BYPASS_PREFIX)) {
    const stalled = await waitForRoutesReady();
    if (stalled) return stalled;
  }

  // Set the server reference for WebSocket pub/sub after startup
  if (wsHandler && !server.upgrade) {
    // Server doesn't support WebSocket upgrade (shouldn't happen with Bun)
    return app.fetch(req, server);
  }

  // Give the WebSocket handler the server reference if needed
  // Cast is safe: signal handler only reads its own fields via connectionType guard
  wsHandler?.setServer(server as unknown as Server<WebSocketData>);

  // SECURITY: WebSocket upgrades are handled here, BEFORE the Hono app — so the
  // host-routing middleware (which enforces the public-host allow-list) never
  // sees them. Gate them explicitly: a matched custom-domain public host exposes
  // ONLY its allow-listed HTTP endpoints (status pages declare no WS), so refuse
  // any WS upgrade there. Unknown / primary hosts are unaffected.
  if (url.pathname === "/api/signals/ws" || url.pathname.startsWith("/api/ws/")) {
    const found = await matchPublicRequest({
      registry: publicHostRegistry,
      primaryHost,
      header: (name) => req.headers.get(name),
    });
    if (
      found &&
      !found.match.allowedApiPaths.includes(
        stripApiVersionFromPath({ pathname: url.pathname }),
      )
    ) {
      return new Response("Not Found", { status: 404 });
    }
  }

  // Handle WebSocket upgrade for signals
  if (url.pathname === "/api/signals/ws") {
    const admission = await admitSignalSocket({
      request: req,
      resolveCorsOrigin,
      resolveUserId: resolveSignalUserId,
    });
    if (!admission.admitted) return admission.response;
    const { userId } = admission;

    const success = server.upgrade(req, {
      data: {
        connectionType: "signal" as const,
        userId, // undefined for anonymous, set for authenticated users
        createdAt: Date.now(),
        // A copy: the original belongs to the server and ends with the upgrade.
        ...(userId ? { request: new Request(req.url, { headers: new Headers(req.headers) }) } : {}),
      },
    });

    return success
      ? undefined
      : new Response("WebSocket upgrade failed", { status: 500 });
  }

  // Handle WebSocket upgrade for plugin-registered routes (/api/ws/*)
  const WS_PREFIX = "/api/ws/";
  if (url.pathname.startsWith(WS_PREFIX)) {
    const pluginPath = url.pathname.slice(WS_PREFIX.length);
    const handler = pluginManager.getWsStore().getHandler(pluginPath);
    if (!handler) {
      return new Response("Not Found", { status: 404 });
    }

    // Mutable WsConnection proxy — starts as no-op, patched in open() to the real Bun WS.
    // The handler captures this object reference, so patching its methods works.
    const wsProxy = {
      send: (_: string) => {},
      close: () => {},
    };
    const pluginHandlers = handler.onConnection(wsProxy);

    const success = server.upgrade(req, {
      data: {
        connectionType: "plugin" as const,
        createdAt: Date.now(),
        pluginHandlers,
        wsProxy,
      },
    });

    return success
      ? undefined
      : new Response("WebSocket upgrade failed", { status: 500 });
  }

  // Handle regular HTTP requests with Hono
  return app.fetch(req, server);
};

// Bun closes a connection that stays idle (no bytes sent or received) for
// `idleTimeout` seconds. The default is 10s, which severs long agentic chat
// turns: the AI assistant streams an SSE response that can pause >10s between
// chunks while a slow provider "thinks" or a tool runs, surfacing as
// "Error in input stream" on the client. Raise it to Bun's maximum (255s) so a
// multi-step turn is not killed; each streamed chunk resets the idle timer, so
// only a single >255s silent gap would still time out.
const IDLE_TIMEOUT_SECONDS = (() => {
  const raw = Number(process.env.CHECKSTACK_SERVER_IDLE_TIMEOUT_SECONDS);
  // Bun clamps idleTimeout to [0, 255]; keep within range and fall back to max.
  return Number.isFinite(raw) && raw >= 0 && raw <= 255 ? raw : 255;
})();

// Every open WebSocket on this pod (signal + plugin sockets). Graceful shutdown
// sends each a 1001 "going away" close frame so clients reconnect elsewhere.
const openSockets = new Set<import("bun").ServerWebSocket<ServerWsData>>();

/**
 * The host ceiling of one request body (default 2 GiB): what a plugin route may
 * opt into with `maxBodyBytes` (the speech library's model upload is the
 * example). Everything else stays at its much lower limit (see the body-limit
 * middleware above).
 */
const MAX_UPLOAD_CEILING_BYTES = (() => {
  const raw = Number(process.env.CHECKSTACK_MAX_UPLOAD_BYTES);
  return Number.isSafeInteger(raw) && raw >= MAX_PLUGIN_UPLOAD_BYTES ? raw : 2 * 1024 * 1024 * 1024;
})();

const server = Bun.serve<ServerWsData>({
  maxRequestBodySize: MAX_UPLOAD_CEILING_BYTES,
  // Listen port. Defaults to 3000; overridable via PORT so a second instance
  // (e.g. an isolated E2E stack) can run alongside a dev server on another port.
  port: Number(process.env.PORT) || 3000,
  idleTimeout: IDLE_TIMEOUT_SECONDS,
  fetch,
  websocket: {
    // Type template for ws.data
    open(ws: import("bun").ServerWebSocket<ServerWsData>) {
      openSockets.add(ws);
      if (ws.data.connectionType === "plugin") {
        // Patch the mutable proxy to wire through to the real Bun WebSocket
        ws.data.wsProxy.send = (data: string) => ws.send(data);
        ws.data.wsProxy.close = (code?: number, reason?: string) =>
          ws.close(code, reason);
        return;
      }
      // Signal connection
      wsHandler?.websocket.open(
        ws as unknown as import("bun").ServerWebSocket<WebSocketData>,
      );
    },

    message(
      ws: import("bun").ServerWebSocket<ServerWsData>,
      message: string | Buffer,
    ) {
      if (ws.data.connectionType === "plugin") {
        const pluginHandlers = ws.data.pluginHandlers;
        // A plugin handler that throws (sync) or rejects (async) must never
        // surface as an unhandled rejection that can take the process down.
        void Promise.resolve()
          .then(() => pluginHandlers.onMessage(message.toString()))
          .catch((error: unknown) => {
            rootLogger.error(
              `Plugin WebSocket message handler failed: ${extractErrorMessage(error)}`,
            );
          });
        return;
      }
      wsHandler?.websocket.message(
        ws as unknown as import("bun").ServerWebSocket<WebSocketData>,
        message,
      );
    },

    close(
      ws: import("bun").ServerWebSocket<ServerWsData>,
      code: number,
      reason: string,
    ) {
      openSockets.delete(ws);
      if (ws.data.connectionType === "plugin") {
        ws.data.pluginHandlers.onClose();
        return;
      }
      wsHandler?.websocket.close(
        ws as unknown as import("bun").ServerWebSocket<WebSocketData>,
        code,
        reason,
      );
    },
  },
});

// =============================================================================
// GRACEFUL SHUTDOWN
// =============================================================================
//
// SIGTERM (rolling deploy) / SIGINT (Ctrl+C): stop taking traffic, let work in
// flight finish, give plugins a chance to flush buffered state, close queue
// workers (BullMQ lets the current job finish; anything unfinished is
// re-delivered, never lost), then close the cache and the database pools.
// A second signal, or the global timeout, forces exit(1). The orchestration is
// the pure `createShutdownCoordinator`; this block only wires the real steps.

/** Pause after flipping readiness so load balancers stop routing here. */
const SHUTDOWN_READINESS_DELAY_MS = (() => {
  const raw = Number(process.env.CHECKSTACK_SHUTDOWN_READINESS_DELAY_MS);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
})();
const SHUTDOWN_DRAIN_TIMEOUT_MS = 10_000;
const SHUTDOWN_TIMEOUT_MS = parseShutdownTimeoutMs({
  raw: process.env.CHECKSTACK_SHUTDOWN_TIMEOUT_MS,
});
const shutdownDeadline = { at: Number.POSITIVE_INFINITY };

let selfCalls: ReturnType<typeof listenForSelfCallsOnly> | undefined;

const shutdownSteps: ShutdownStep[] = [
  {
    name: "readiness-delay",
    timeoutMs: SHUTDOWN_READINESS_DELAY_MS + 1000,
    run: async () => {
      // /.checkstack/ready already reports 503 (isShuttingDown).
      if (SHUTDOWN_READINESS_DELAY_MS > 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, SHUTDOWN_READINESS_DELAY_MS),
        );
      }
    },
  },
  {
    name: "stop-listening",
    run: async () => {
      // Refuse new HTTP and WebSocket connections; requests in flight continue,
      // and they and the queue jobs can still call this instance.
      selfCalls = listenForSelfCallsOnly({
        server,
        listen: ({ hostname, port }) =>
          Bun.serve({
            hostname,
            port,
            maxRequestBodySize: MAX_UPLOAD_CEILING_BYTES,
            idleTimeout: IDLE_TIMEOUT_SECONDS,
            fetch: (request, loopback) => app.fetch(request, loopback),
          }),
        onError: (error) =>
          rootLogger.warn(
            `This instance cannot call itself while it shuts down: ${extractErrorMessage(error)}`,
          ),
      });
    },
  },
  {
    name: "quiesce-plugins",
    // Plugins stop taking new work and end long-lived responses (SSE) so the
    // drain below is not held up by them.
    timeoutMs: SHUTDOWN_DRAIN_TIMEOUT_MS,
    run: async () => {
      const result = await pluginManager.shutdownPlugins({
        phase: "quiesce",
        phaseDeadline: shutdownDeadline.at,
      });
      rootLogger.info(
        `Plugin quiesce: ${result.ran} ran, ${result.failed} failed, ${result.timedOut} timed out`,
      );
    },
  },
  {
    name: "websockets-going-away",
    run: async () => {
      // A proper close frame (1001) so browsers and satellites reconnect to
      // another pod at once instead of waiting for a connection reset.
      wsHandler?.stop();
      const count = closeSocketsGoingAway({ sockets: openSockets });
      if (count > 0) {
        rootLogger.info(`Sent close frame 1001 to ${count} WebSocket(s)`);
      }
    },
  },
  {
    name: "drain-requests",
    timeoutMs: SHUTDOWN_DRAIN_TIMEOUT_MS + 1000,
    run: async () => {
      const pending = await waitForDrain({
        getPending: () => selfCalls?.pendingRequests() ?? server.pendingRequests,
        timeoutMs: SHUTDOWN_DRAIN_TIMEOUT_MS,
        clock: systemClock,
      });
      if (pending > 0) {
        rootLogger.warn(`Abandoning ${pending} in-flight request(s) at shutdown`);
      }
    },
  },
  {
    name: "plugin-hooks",
    // Each hook has its own timeout; this bounds the whole phase.
    timeoutMs: SHUTDOWN_TIMEOUT_MS,
    run: async () => {
      const result = await pluginManager.shutdownPlugins({
        phaseDeadline: shutdownDeadline.at,
      });
      rootLogger.info(
        `Plugin shutdown: ${result.ran} ran, ${result.failed} failed, ${result.timedOut} timed out, ${result.skipped} skipped`,
      );
    },
  },
  {
    name: "close-websockets",
    run: async () => {
      for (const socket of openSockets) socket.terminate();
    },
  },
  {
    name: "leave-cluster",
    // Off the list at once, so an install does not wait for this instance.
    run: async () => {
      await pluginManager.leaveCluster();
    },
  },
  {
    name: "event-bus",
    run: async () => {
      await shutdownTargets.eventBus?.shutdown();
    },
  },
  {
    name: "queues",
    // BullMQ `worker.close()` waits for the active job to finish.
    timeoutMs: SHUTDOWN_TIMEOUT_MS,
    run: async () => {
      await shutdownTargets.queueManager?.shutdown();
    },
  },
  {
    name: "close-listener",
    // After the queues: a job that finishes may still call this instance.
    run: async () => {
      await (selfCalls ? selfCalls.close() : server.stop(true));
    },
  },
  {
    name: "cache",
    run: async () => {
      await shutdownTargets.cacheManager?.shutdown();
    },
  },
  {
    name: "metrics",
    run: async () => {
      await stopMetrics();
    },
  },
  {
    name: "database",
    run: async () => {
      await Promise.all([adminPool.end(), lockPool.end()]);
    },
  },
];

const shutdownCoordinator = createShutdownCoordinator({
  steps: shutdownSteps,
  globalTimeoutMs: SHUTDOWN_TIMEOUT_MS,
  exit: (code) => {
    // eslint-disable-next-line unicorn/no-process-exit -- terminal step of the graceful shutdown
    process.exit(code);
  },
  logger: {
    info: (message) => rootLogger.info(message),
    warn: (message, error) => rootLogger.warn(message, error),
    error: (message, error) => rootLogger.error(message, error),
  },
  clock: systemClock,
});
shutdownDeadline.at = Date.now() + SHUTDOWN_TIMEOUT_MS;

for (const signalName of ["SIGTERM", "SIGINT"] as const) {
  process.on(signalName, () => {
    shutdownDeadline.at = Date.now() + SHUTDOWN_TIMEOUT_MS;
    shutdownCoordinator.handleSignal(signalName);
  });
}

// `init()` is still running here, but its own catch ends the process.
installProcessErrorHandlers({
  logger: { error: (message) => rootLogger.error(message) },
  onFatal: () => {
    shutdownDeadline.at = Date.now() + SHUTDOWN_TIMEOUT_MS;
    shutdownCoordinator.handleFatalError();
  },
});

export { jwtService } from "./services/jwt";
