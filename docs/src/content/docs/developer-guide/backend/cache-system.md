---
title: "Cache System"
description: "The cache system provides pluggable, scoped, TTL-based key-value storage for plugins. It mirrors the Queue System pattern: a tiny core defines the contract, and backend implementations ship as plug…"
---

The cache system provides pluggable, scoped, TTL-based key-value storage for plugins. It mirrors the [Queue System](/checkstack/developer-guide/backend/queue-system/) pattern: a tiny core defines the contract, and backend implementations ship as plugins.

## Architecture

```text
core/cache-api         → CacheProvider interface, CachePlugin contract, CacheManager, scoped cache factory
core/cache-common      → DTOs, RPC contract, access rules
core/cache-backend     → RPC router for configuration endpoints
core/cache-frontend    → Configuration tab (registered in Settings > Platform > Queue and cache)
plugins/cache-memory-backend  → Default in-memory implementation (per-pod)
plugins/cache-memory-common   → Access rules for the memory plugin
plugins/cache-redis-backend   → Distributed Redis implementation (shared across pods)
plugins/cache-redis-common    → Access rules for the redis plugin
```

The core only depends on the `CacheProvider` and `CachePlugin` types - no backend implementation lives in `core/`. Both the default in-memory backend and the Redis backend are regular plugins, exactly the same as `queue-memory-backend` / `queue-bullmq-backend`.

Which backend is active is an operational choice with a correctness consequence: the in-memory backend is **per-pod** (each pod has its own Map), so it is only correct for single-instance deployments and dev. A horizontally-scaled cluster MUST select a distributed backend such as Redis - see [Distributed caching and horizontal scale](#distributed-caching-and-horizontal-scale).

## CacheProvider Interface

All caching goes through this minimal interface, defined in [core/cache-api/src/cache-provider.ts](https://github.com/enyineer/checkstack/blob/main/core/cache-api/src/cache-provider.ts):

```typescript
interface CacheProvider {
  get<T>(args: { key: string }): Promise<T | undefined>;
  set<T>(args: { key: string; value: T; ttlMs?: number }): Promise<void>;
  delete(args: { key: string }): Promise<void>;
  deleteByPrefix(args: { prefix: string }): Promise<number>;
  has(args: { key: string }): Promise<boolean>;

  // Optional, declared lifecycle and inspection:
  testConnection?(): Promise<ConnectionTestOutcome>; // absent: nothing to connect to
  close?(): Promise<void>;                           // release connections and timers
  getStats?(): Promise<CacheStats>;                  // only with capabilities.stats
  listEntries?(args: ListEntriesOptions): Promise<ListEntriesResult>; // only with capabilities.listEntries
}
```

Notes:

- `get` returns `undefined` for missing **and** expired keys - TTL is enforced lazily on read.
- `set` replaces both value and TTL when the key already exists.
- `has` exists so callers can distinguish "missing" from "stored as `undefined`" without paying for full deserialization.
- Every method takes ONE typed object (`get({ key })`, `set({ key, value, ttlMs })`), so an option can be added later without breaking a caller.
- `close()` is the declared way to release resources; the manager calls it when the backend is switched, when the plugin is uninstalled and on shutdown. Nothing is detected by duck typing.
- Implementations must be safe to call concurrently. The provider owns its internal state (eviction, connections, sweepers); callers only see the operations above.

## Scoped Caches

Plugins must never call the underlying provider directly. The `createScopedCache` factory transparently prefixes every key with the plugin id, preventing key collisions across plugins:

```typescript
import { createScopedCache } from "@checkstack/cache-api";

const scoped = createScopedCache({
  pluginId: "my-plugin",
  provider: cacheManager.getProvider(),
});

await scoped.set({ key: "foo", value });  // physically stored as "my-plugin:foo"
await scoped.get({ key: "foo" });         // looks up "my-plugin:foo"
```

The factory follows the same shape as the rest of the codebase: object-destructured arguments, `CacheProvider` in / `CacheProvider` out. See `createScopedCache` in [core/cache-api/src/cache-provider.ts](https://github.com/enyineer/checkstack/blob/main/core/cache-api/src/cache-provider.ts).

> **Pattern**: this mirrors the scoped registry pattern used by `HealthCheckRegistry`, `CollectorRegistry`, etc. A plugin should only ever see resources scoped to itself.

## Instance namespacing

The default memory cache is per-process, so two instances sharing infrastructure are already isolated - no namespacing is needed. A SHARED cache provider (such as the Redis backend) that could be reached by more than one instance MUST namespace its keys so a secondary instance cannot collide with the default one. Fold `coreServices.instanceRuntime.namespace` into the key prefix your provider builds, exactly as the BullMQ queue backend does. The shipped `cache-redis-backend` does this: it folds the namespace into its `keyPrefix` (`<namespace>:cache:` for a secondary instance, `cache:` for the default), so the PR-preview instance and the default instance share one Redis without colliding. See [Parallel instances and namespacing](/checkstack/developer-guide/architecture/parallel-instances/).

## Using the Cache from a Backend Plugin

Backend plugins receive `cacheManager` via `coreServices.cacheManager` and call `getProvider()` to obtain the active provider:

```ts
import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import { createCachedScope } from "@checkstack/cache-utils";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        cacheManager: coreServices.cacheManager,
        rpc: coreServices.rpc,
      },
      init: async ({ cacheManager, rpc }) => {
        // Create the scope once. Read and write through it in handlers and jobs.
        const cache = createCachedScope({
          cacheManager,
          pluginId: pluginMetadata.pluginId,
          defaultTtlMs: 60_000,
        });
        rpc.registerRouter({ router: createRouter({ cache }), contract: widgetContract });
      },
    });
  },
});
```

> [!NOTE]
> No backend serves while the plugins' `init` functions run: a read misses and a written value is dropped. A `delete` is carried out as soon as the backend serves, so an invalidation is never lost. From `afterPluginsReady` on, the cache works fully. Create your scope in `init`, and fill it later.

Two important properties:

1. **`cacheManager.getProvider()` always returns the *currently active* provider.** When the operator switches the backend under **Settings > Platform > Queue and cache**, `setActiveBackend` shuts down the old provider and replaces the reference atomically.
2. **`createScopedCache` is a thin wrapper, not a copy.** Calling it once per init and storing the scoped provider is fine.

For real-world usage, see [core/anomaly-backend/src/plugin.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-backend/src/plugin.ts) and [core/anomaly-backend/src/jobs/baseline-analyzer.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-backend/src/jobs/baseline-analyzer.ts) - the anomaly detection plugin caches per-field baselines under keys like `baseline:${configurationId}:${systemId}:${fieldPath}`.

## CachePlugin Contract

Cache backends implement `CachePlugin<Config>` ([core/cache-api/src/cache-plugin.ts](https://github.com/enyineer/checkstack/blob/main/core/cache-api/src/cache-plugin.ts)):

```typescript
import type { PluginIcon, Text } from "@checkstack/common";

interface CachePlugin<Config = unknown> extends RegistryDefinition<Config, CacheCapabilities> {
  id: string;
  label: Text;
  description?: Text;
  icon?: PluginIcon;
  config: Versioned<Config>; // schema, version and migrations
  capabilities: CacheCapabilities; // declared, required
  isDefault?: boolean;             // the backend a fresh install starts on
  createProvider(args: { config: Config; logger: Logger }): CacheProvider;
}

type CacheCapabilities = {
  distributed: boolean; // every replica shares one cache; false = one instance only
  persistent: boolean;  // values survive a restart
  stats: boolean;       // the provider implements getStats
  listEntries: boolean; // the provider implements listEntries
};
```

| Field | Purpose |
|---|---|
| `id` | Stable identifier (e.g. `"memory"`, `"redis"`) - the PERSISTED active-backend id, so it never changes once shipped. The platform never branches on it. |
| `label` | Human-readable name shown in the cache backend selector (sentence case). A `Text`. |
| `description` | Optional one-line description shown next to the selector. A `Text`. |
| `capabilities` | What the backend is. The settings page warns for a backend that is not `distributed`, the runtime panel offers stats and entries only when `stats` / `listEntries` are declared. Required. |
| `isDefault` | `true` on the in-process backend a fresh install starts on. At most one backend may declare it, and its config schema must parse `{}` (every field has a default); a violation throws at registration naming both plugins. |
| `config` | A `Versioned<Config>`: the Zod schema validating the operator-supplied configuration (the Cache configuration tab renders form controls from it), its version and its migrations. Bump the version when changing the schema in a non-additive way. |
| `createProvider({ config, logger })` | Build and return a fresh provider for the given config. Called once per `setActiveBackend`. |

The `InMemoryCachePlugin` ([plugins/cache-memory-backend/src/plugin.ts](https://github.com/enyineer/checkstack/blob/main/plugins/cache-memory-backend/src/plugin.ts)) is the canonical example: ~30 lines, two configurable fields (`maxEntries`, `sweepIntervalMs`).

### Authoring a New Cache Backend

> [!NOTE]
> A Redis backend already ships as `plugins/cache-redis-backend` - select it under **Settings > Platform > Queue and cache** rather than writing your own. The example below is the general recipe for any other distributed store (Memcached, a managed KV, ...). For a real distributed provider, read [plugins/cache-redis-backend/src/redis-cache.ts](https://github.com/enyineer/checkstack/blob/main/plugins/cache-redis-backend/src/redis-cache.ts): note that it serializes values with `v8.serialize` rather than JSON so `Date`/`Map`/`Set` survive the round trip (several cached payloads carry `Date`s that JSON would flatten to strings), and reports `scope: "cluster"` from `getStats` so the UI can flag which caches are shared.

A new cache plugin is a regular backend plugin that registers itself on `cacheBackendExtensionPoint`:

```typescript
import {
  createBackendPlugin,
  coreServices,
  cacheBackendExtensionPoint,
} from "@checkstack/backend-api";
import { Versioned } from "@checkstack/common";
import { z } from "zod";
import type {
  CacheCapabilities,
  CachePlugin,
  CacheProvider,
  CreateProviderArgs,
} from "@checkstack/cache-api";
import { pluginMetadata } from "./plugin-metadata";

const configSchema = z.object({
  url: z.string().url().max(2048).describe("Redis connection URL"),
  keyPrefix: z.string().max(64).default("checkstack:"),
});

class RedisCachePlugin implements CachePlugin<z.infer<typeof configSchema>> {
  id = "redis";
  label = "Redis";
  description = "Distributed cache backed by Redis";
  config = new Versioned({ version: 1, schema: configSchema });

  // Declared, never inferred from the id.
  capabilities: CacheCapabilities = {
    distributed: true,
    persistent: false,
    stats: false,
    listEntries: false,
  };

  createProvider({
    config,
    logger,
  }: CreateProviderArgs<z.infer<typeof configSchema>>): CacheProvider {
    return new RedisCacheProvider(config, logger);
  }
}

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      // The cache manager needs the backends registered: initialize first.
      contributes: [cacheBackendExtensionPoint],
      deps: {},
      init: async () => {
        env.getExtensionPoint(cacheBackendExtensionPoint).register(
          new RedisCachePlugin(),
        );
      },
    });
  },
});
```

Implementation requirements for the provider class:

- **Honor TTL.** `set` with a `ttlMs` argument must guarantee the key disappears after that interval (passive expiry on `get` / `has` is acceptable; active sweep is encouraged).
- **Be tolerant on `get`.** Missing/expired keys must return `undefined`, never throw.
- **Be idempotent on `delete`.** Deleting a non-existent key is a no-op.
- **Release resources in `close()`.** The `CacheManager` calls `close` when it swaps providers, when your plugin is uninstalled and on shutdown; release any timers, sockets, or background tasks there.
- **Implement `testConnection()` when there is something to connect to.** Return a `ConnectionTestOutcome`: `ok: false` with a message (and the underlying error in `details`) when the backend cannot be reached. A backend without it is probed with a write round trip.
- **Declare `contributes`.** Register from an `init` that declares `contributes: [cacheBackendExtensionPoint]`; the host fails the plugin's boot otherwise (and `scripts/extension-point-ordering.test.ts` checks it statically).

## CacheManager

`CacheManager` ([core/cache-api/src/cache-manager.ts](https://github.com/enyineer/checkstack/blob/main/core/cache-api/src/cache-manager.ts)) owns provider lifecycle:

| Method | Purpose |
|---|---|
| `getProvider()` | Returns the currently active `CacheProvider`. |
| `getActivePlugin()` | Returns the active plugin id (e.g., `"memory"`). |
| `getActiveConfig()` | Returns the persisted config object for the active plugin. |
| `getActiveState()` | `{ status: "active" }`, or `{ status: "unavailable", reason }` when the active backend's plugin is not installed. |
| `setActiveBackend({ pluginId, config })` | Validates config against the plugin's `config`, tests the connection, persists the choice, then atomically replaces the active reference and closes the old provider. Throws if the connection test fails. |
| `testBackend({ pluginId, config })` | Tests a candidate backend without activating it; always answers with a `ConnectionTestResult` (a failure is `ok: false`). |
| `shutdown()` | Closes the active provider on application shutdown. |

`getProvider()` returns a stable forwarding proxy, so a plugin that captured it keeps working across backend switches.

The manager listens to the owned `cache.backend` registry. When the plugin that contributed the ACTIVE backend is uninstalled, the manager closes the provider it built, serves an empty cache (reads miss, writes are dropped; a cache may always be empty), logs an error and reports `unavailable` with the reason. It does not silently fall back to another backend. When the plugin is installed again, the provider is rebuilt from the stored config.

## RPC Contract

The cache backend exposes these RPC endpoints used by **Settings > Platform > Queue and cache**:

| Endpoint | Access | Description |
|---|---|---|
| `getPlugins` | `cache.cache.read` | List available cache plugins: the shared registry metadata (id, label, description, icon), the declared `capabilities`, `isDefault` and the config schema. |
| `getConfiguration` | `cache.cache.read` | Get the active plugin id, its current configuration and `status` (`active` or `unavailable` with `unavailableReason`). |
| `updateConfiguration` | `cache.cache.manage` | Switch the active backend (validates, tests the connection, persists). |
| `testConnection` | `cache.cache.manage` | Test a candidate backend and config without saving it; returns a `ConnectionTestResult`. |
| `getRuntimeStats`, `listEntries` | `cache.cache.read` | Runtime figures; answered from the backend's declared `capabilities.stats` / `capabilities.listEntries`. |

## Boot Sequence

1. The cache backend registry and `CacheManagerImpl` are created in `core/backend/src/index.ts`.
2. The registry is offered as `cacheBackendExtensionPoint` and the manager is registered as a core service (`coreServices.cacheManager`).
3. Cache plugins (e.g., `cache-memory-backend`) register themselves during `init`.
4. When every `init` has run and before the first `afterPluginsReady`, `cacheManager.loadConfiguration()` reads the persisted backend choice, creates the provider and carries out the deletes made so far.
5. `cacheManager.startPolling()` follows the shared pointer: when another pod switches the backend, this pod swaps its own provider (and closes the old one) within a few seconds instead of serving the previous backend until it restarts.

## Default In-Memory Backend

The shipped `InMemoryCache` ([plugins/cache-memory-backend/src/memory-cache.ts](https://github.com/enyineer/checkstack/blob/main/plugins/cache-memory-backend/src/memory-cache.ts)) provides:

- **Passive TTL eviction** on `get()` and `has()`.
- **Active sweep** - a background timer periodically removes expired entries.
- **LRU-style capacity limits** - oldest entries (by insertion order) are evicted when `maxEntries` is reached.

Configuration:

| Field | Default | Purpose |
|---|---|---|
| `maxEntries` | `10_000` | Maximum number of cache entries before insertion-order eviction kicks in. |
| `sweepIntervalMs` | `60_000` | Background sweep interval. Set to `0` to disable active sweeping. |

This backend is appropriate for single-instance deployments and the dev environment. For multi-instance clusters, select the shipped Redis backend (or another distributed plugin) under **Settings > Platform > Queue and cache** - see the next section.

## Distributed caching and horizontal scale

The cache is not just a convenience for individual plugins - several **platform caches** sit on the hot request path and rely on the active backend for cross-pod coherence:

- **System health status** (`healthcheck-backend`): the per-`(system, environment)` derived status behind dashboard badges, the bulk status endpoint, the dependency-map matrix, and the AI signals scan.
- **Auth read path** (`auth-backend` + `core/backend`): `user -> role ids`, `role -> access-rule ids`, and the anonymous role's effective rules - resolved on essentially every authenticated (and every public) request.

These caches are read-through with change-gated invalidation on mutation. Crucially, **their cross-pod coherence comes entirely from the active cache backend, not from any application-level broadcast**: an invalidation is a `delete` on the shared store, and a value written or deleted by one pod is immediately visible to all pods that share it.

That design has a hard operational consequence:

> [!CAUTION]
> The default in-memory backend is **per-pod**. Under horizontal scale it gives each pod its OWN cache, so a mutation on pod A does not evict pod B's entry, and a user load-balanced to pod B can see a stale authorization decision or health status until the short TTL expires. **If you run more than one pod, you MUST select a distributed backend (Redis).** With Redis, every pod shares one store, so an invalidation is seen everywhere at once and the caches stay coherent.

Why a distributed cache rather than pod-local caches kept coherent by an event-bus broadcast? Because the platform already runs a shared cache: reusing it means one coherence mechanism (a `delete` on the shared store) instead of two (a per-pod cache PLUS a broadcast to invalidate it), no broadcast-drop edge cases, and a read that is still far cheaper than the DB query it replaces - a cache `GET` is sub-millisecond, non-blocking, and does not consume a database connection. The trade-off is a network round-trip to the cache on a miss, which is the standard pattern for session/permission data in horizontally-scaled applications.

The residual race - an in-flight loader that writes just after a concurrent `delete` - is bounded by the entry TTL (15s for health status, 60s for the auth caches), the same bound the broadcast design had. TTL is a safety net here, never the primary invalidation mechanism.

When you add a query-heavy read path, prefer indexes plus this shared cache over inventing a new pod-local cache; a pod-local cache reintroduces the per-pod staleness this section warns about. See the repository rule `.claude/rules/optimization.md`.

## Configuration UI

The cache backend is configured in the Cache section of Settings > Platform > Queue and cache - see [Queue and cache settings](/checkstack/developer-guide/frontend/infrastructure-config/).

## Related Documentation

- [Queue System](/checkstack/developer-guide/backend/queue-system/) - sibling pattern, more sophisticated lifecycle.
- [Plugin Architecture](/checkstack/developer-guide/architecture/plugin-system/) - overall plugin model.
- [Queue and cache settings](/checkstack/developer-guide/frontend/infrastructure-config/) - the settings page that hosts the Cache section.
