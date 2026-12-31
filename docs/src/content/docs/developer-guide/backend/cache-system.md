---
title: "Cache system"
description: Cache hot reads from your plugin on the shared platform cache, invalidate them on every write, and add a cache backend of your own.
---

The cache keeps the result of a hot read so that not every request runs the query. Your plugin caches through one shared, typed helper; an administrator chooses where the values live. You only need the second half of this page to write a cache backend.

## Cache a read

Fix the query first (an index, no query per row). When a read is still hot and its data changes rarely, wrap it with `createCachedScope`:

```ts
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { createCachedScope } from "@checkstack/cache-utils";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      schema,
      deps: {
        cacheManager: coreServices.cacheManager,
        logger: coreServices.logger,
        rpc: coreServices.rpc,
      },
      init: async ({ cacheManager, database, logger, rpc }) => {
        const cache = createCachedScope({
          cacheManager,
          pluginId: pluginMetadata.pluginId,
          defaultTtlMs: 60_000,
          onError: ({ op, error }) => logger.warn(`cache ${op} failed`, { error }),
        });
        const items = createItemService({ database, cache });
        rpc.registerRouter({ router: createRouter({ items }), contract: widgetContract });
      },
    });
  },
});
```

```ts
// In the service: read through the cache.
const getItem = (id: string) =>
  cache.wrap({ key: `item:${id}`, loader: () => repository.findItem(id) });

// After EVERY committed write that changes the item.
await cache.invalidate({ key: `item:${id}` });
```

- Every key is stored under your plugin id, so plugins never collide.
- A cache outage never fails the read: the loader runs instead.
- Concurrent reads of one key share a single loader call, and an invalidation during a load wins over the value being loaded.
- For a list of ids use `wrapManyBatched({ ids, keyFor, load })`, which loads all misses in one query. `load` returns the values in the order of the ids it got.
- `undefined` is not cached. Return `null` for "not found".
- Never cache a result that depends on the caller, unless the caller is part of the key.
- `invalidatePrefix({ prefix })` removes a family of keys. Prefer one `invalidate` per changed item.
- The default in-memory backend belongs to one instance. An invalidation reaches the others only with a distributed backend such as Redis, see [several instances](#distributed-caching-and-horizontal-scale).

> [!NOTE]
> No backend serves while the plugins' `init` functions run: a read misses and a written value is dropped. An invalidation is carried out as soon as the backend serves, so it is never lost. From `afterPluginsReady` on, the cache works fully. Create your scope in `init`, and fill it later.

For a real example, see how the health check plugin caches the status of a system in [core/healthcheck-backend/src/cache.ts](https://github.com/enyineer/checkstack/blob/main/core/healthcheck-backend/src/cache.ts).

### Test it

`createFakeCacheManager` is a working in-memory cache. Read, write and read again to prove that the write invalidates:

```ts
import { expect, it } from "bun:test";
import { createCachedScope } from "@checkstack/cache-utils";
import { createFakeCacheManager } from "@checkstack/test-utils-backend";

it("reads the new name after a rename", async () => {
  const cache = createCachedScope({
    cacheManager: createFakeCacheManager(),
    pluginId: "widget",
  });
  const items = createItemService({ database: fakeRepository(), cache });

  expect((await items.getItem("i1"))?.name).toBe("Old");
  await items.rename({ id: "i1", name: "New" });
  expect((await items.getItem("i1"))?.name).toBe("New");
});
```

`createTestPlugin` hands the same fake to a plugin that depends on `coreServices.cacheManager`.

## Distributed caching and horizontal scale

The cache is not just a convenience for individual plugins - several **platform caches** sit on the hot request path and rely on the active backend for cross-pod coherence:

- **System health status** (`healthcheck-backend`): the per-`(system, environment)` derived status behind dashboard badges, the bulk status endpoint, the dependency-map matrix, and the AI signals scan.
- **Auth read path** (`auth-backend` + `core/backend`): `user -> role ids`, `role -> access-rule ids`, and the anonymous role's effective rules - resolved on essentially every authenticated (and every public) request.

These caches are read-through with change-gated invalidation on mutation. Crucially, **their cross-pod coherence comes entirely from the active cache backend, not from any application-level broadcast**: an invalidation is a `delete` on the shared store, and a value written or deleted by one pod is immediately visible to all pods that share it.

That design has a hard operational consequence:

> [!CAUTION]
> The default in-memory backend is **per-pod**. Under horizontal scale it gives each pod its OWN cache, so a mutation on pod A does not evict pod B's entry, and a user load-balanced to pod B can see a stale authorization decision or health status until the short TTL expires. **If you run more than one pod, you MUST select a distributed backend (Redis).** With Redis, every pod shares one store, so an invalidation is seen everywhere at once and the caches stay coherent.

A `CachedScope` also covers the load that is running while a mutation invalidates its key (`invalidate` or `invalidatePrefix`): the value it read before the change is not written back. On a distributed backend this works across pods, through a short-lived marker the invalidation leaves in the cache. What remains is the moment between the last look at the marker and the write, bounded by the entry TTL (15s for health status, 60s for the auth caches). TTL is a safety net here, never the primary invalidation mechanism.

When you add a query-heavy read path, prefer indexes plus this shared cache over inventing a new pod-local cache; a pod-local cache reintroduces the per-pod staleness this section warns about.

### The in-memory backend

The shipped `InMemoryCache` ([plugins/cache-memory-backend/src/memory-cache.ts](https://github.com/enyineer/checkstack/blob/main/plugins/cache-memory-backend/src/memory-cache.ts)) provides:

- **Passive TTL eviction** on `get()` and `has()`.
- **Active sweep** - a background timer periodically removes expired entries.
- **A size limit** - when `maxEntries` is reached, the entry that was inserted first is evicted, however often it is read.

Configuration:

| Field | Default | Purpose |
|---|---|---|
| `maxEntries` | `10_000` | Maximum number of cache entries before insertion-order eviction kicks in. |
| `sweepIntervalMs` | `60_000` | Background sweep interval. Set to `0` to disable active sweeping. |

This backend is appropriate for single-instance deployments and the dev environment. For multi-instance clusters, select the shipped Redis backend (or another distributed plugin) under **Settings > Platform > Queue and cache**.

## Write a cache backend

A cache backend is a plugin that registers a `CachePlugin`: metadata, a versioned config, declared capabilities and a factory for `CacheProvider` objects.

### The CachePlugin contract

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

### The CacheProvider interface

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
- `close()` is the declared way to release resources; the manager calls it when the backend is switched, when the plugin is uninstalled and on shutdown.
- Implementations must be safe to call concurrently. The provider owns its internal state (eviction, connections, sweepers); callers only see the operations above.

### Register it

> [!NOTE]
> A Redis backend already ships as `plugins/cache-redis-backend` - select it under **Settings > Platform > Queue and cache** rather than writing your own. The example below is the general recipe for any other distributed store (Memcached, a managed KV, ...). For a real distributed provider, read [plugins/cache-redis-backend/src/redis-cache.ts](https://github.com/enyineer/checkstack/blob/main/plugins/cache-redis-backend/src/redis-cache.ts): note that it serializes values with `v8.serialize` rather than JSON so `Date`/`Map`/`Set` survive the round trip (several cached payloads carry `Date`s that JSON would flatten to strings), and reports `scope: "cluster"` from `getStats` so the UI can flag which caches are shared.

A new cache plugin is a regular backend plugin that registers itself on `cacheBackendExtensionPoint`:

```typescript
import {
  createBackendPlugin,
  coreServices,
  cacheBackendExtensionPoint,
} from "@checkstack/backend-api";
import { secret, Versioned } from "@checkstack/common";
import { z } from "zod";
import type {
  CacheCapabilities,
  CachePlugin,
  CacheProvider,
  CreateProviderArgs,
} from "@checkstack/cache-api";
import { pluginMetadata } from "./plugin-metadata";

const configSchema = z.object({
  url: secret().max(2048).describe("Connection URL, with its password"),
});

class AcmeCachePlugin implements CachePlugin<z.infer<typeof configSchema>> {
  id = "acme-kv";
  label = "Acme KV";
  description = "Distributed cache on Acme KV";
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
    return new AcmeCacheProvider(config, logger);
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
          new AcmeCachePlugin(),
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
- **Declare `contributes`.** Register from an `init` that declares `contributes: [cacheBackendExtensionPoint]`; the host fails the plugin's boot otherwise.

### Statistics

`getStats` returns `{ keyCount, sizeBytes, hits, misses, scope }` for the runtime panel. A number is `null` when your backend cannot tell it cheaply. `scope` is `"cluster"` when the numbers cover all instances and `"instance"` when they are this process's own; the panel then says that they come from one server.

`listEntries({ offset, limit, sortBy })` returns the key, size and expiry of each entry, never its value. Both are called only when the matching capability is declared.

### Instance namespacing

The default memory cache is per-process, so two instances sharing infrastructure are already isolated - no namespacing is needed. A SHARED cache provider (such as the Redis backend) that could be reached by more than one instance MUST namespace its keys so a secondary instance cannot collide with the default one. Fold `coreServices.instanceRuntime.namespace` into the key prefix your provider builds, exactly as the BullMQ queue backend does. The shipped `cache-redis-backend` does this: it folds the namespace into its `keyPrefix` (`<namespace>:cache:` for a secondary instance, `cache:` for the default), so the PR-preview instance and the default instance share one Redis without colliding. See [Parallel instances and namespacing](/checkstack/developer-guide/architecture/parallel-instances/).

### The CacheManager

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

### Endpoints

The cache backend exposes these RPC endpoints behind **Settings > Platform > Queue and cache**:

| Endpoint | Access | Description |
|---|---|---|
| `getPlugins` | `cache.cache.read` | List available cache plugins: the shared registry metadata (id, label, description, icon), the declared `capabilities`, `isDefault` and the config schema. |
| `getConfiguration` | `cache.cache.read` | Get the active plugin id, its current configuration and `status` (`active` or `unavailable` with `unavailableReason`). |
| `updateConfiguration` | `cache.cache.manage` | Switch the active backend (validates, tests the connection, persists). |
| `testConnection` | `cache.cache.manage` | Test a candidate backend and config without saving it; returns a `ConnectionTestResult`. |
| `getRuntimeStats`, `listEntries` | `cache.cache.read` | Runtime figures; answered from the backend's declared `capabilities.stats` / `capabilities.listEntries`. |

### Boot sequence

1. The cache backend registry and `CacheManagerImpl` are created in `core/backend/src/index.ts`.
2. The registry is offered as `cacheBackendExtensionPoint` and the manager is registered as a core service (`coreServices.cacheManager`).
3. Cache plugins (e.g., `cache-memory-backend`) register themselves during `init`.
4. When every `init` has run and before the first `afterPluginsReady`, `cacheManager.loadConfiguration()` reads the persisted backend choice, creates the provider and carries out the deletes made so far.
5. `cacheManager.startPolling()` follows the shared pointer: when another pod switches the backend, this pod swaps its own provider (and closes the old one) within a few seconds instead of serving the previous backend until it restarts.

### Packages

```text
core/cache-api         → CacheProvider interface, CachePlugin contract, CacheManager, scoped cache factory
core/cache-common      → DTOs, RPC contract, access rules
core/cache-backend     → RPC router for configuration endpoints
core/cache-frontend    → Cache section of Settings > Platform > Queue and cache
plugins/cache-memory-backend  → Default in-memory implementation (per-pod)
plugins/cache-memory-common   → Access rules for the memory plugin
plugins/cache-redis-backend   → Distributed Redis implementation (shared across pods)
plugins/cache-redis-common    → Access rules for the redis plugin
```

The core only depends on the `CacheProvider` and `CachePlugin` types - no backend implementation lives in `core/`. Both the default in-memory backend and the Redis backend are regular plugins, like the [queue backends](/checkstack/developer-guide/backend/queue-system/).

Which backend is active is an operational choice with a correctness consequence: the in-memory backend is **per-pod** (each pod has its own Map), so it is only correct for single-instance deployments and dev. A horizontally-scaled cluster MUST select a distributed backend such as Redis - see [Distributed caching and horizontal scale](#distributed-caching-and-horizontal-scale).

## Next steps

- [Queue system](/checkstack/developer-guide/backend/queue-system/) - background work and schedules.
- [Settings pages](/checkstack/developer-guide/frontend/settings/) - how a plugin adds a section to another plugin's settings page.
- [Backend test utilities](/checkstack/developer-guide/testing/backend-utilities/) - `createTestPlugin` and the fakes.
