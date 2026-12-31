---
title: "Services and calls between plugins"
description: "Call another plugin with a typed client, call an external API without leaking credentials, and look up every core and host service."
---

A backend plugin gets everything it needs from the host by name: typed clients of other plugins under `clients`, and services such as the database or the cache under `deps`.

## Call another plugin

Declare the other plugin's `Api` definition (from its `-common` package) under `clients`. An entry wrapped in `optional(...)` is `undefined` when that plugin is not installed; a required entry of a missing plugin fails the boot and names both plugins.

```ts
import { coreServices, createBackendPlugin, optional } from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      clients: { catalog: CatalogApi, notification: optional(NotificationApi) },
      deps: { logger: coreServices.logger },
      init: async () => {
        // Build services and register the router here. Do not call other plugins yet.
      },
      afterPluginsReady: async ({ clients: { catalog, notification }, logger }) => {
        const { systems } = await catalog.listSystems({});
        logger.info(`Watching ${systems.length} systems`);
        await notification?.registerAlertType(myAlertType);
      },
    });
  },
});
```

> [!IMPORTANT]
> Call other plugins in `afterPluginsReady`, in a handler or in a job, never in `init`. While `init` runs, the plugin you call may not have started yet.

Offer your own procedures the same way: export a definition from your `-common` package.

```ts
import { createClientDefinition } from "@checkstack/common";

export const WidgetApi = createClientDefinition({ plugin: pluginMetadata, contract: widgetContract });
```

### Who the other plugin sees

A `clients` entry (and `coreServices.rpcClient.forPlugin(Api)`, which it is built on) calls as your plugin, with a service token that is trusted with full access. So check yourself what the person who triggered the call may see before you return what you read. To call as that person instead, use a client that forwards their session:

```ts
import { createUserScopedRpcClient, forwardableAuthHeadersFrom } from "@checkstack/backend-api";

const asCaller = createUserScopedRpcClient({
  internalUrl: process.env.INTERNAL_URL || "http://localhost:3000",
  forwardHeaders: forwardableAuthHeadersFrom(context.requestHeaders),
});
const { systems } = await asCaller.forPlugin(CatalogApi).listSystems({});
```

### When a call fails

A failed call throws an `ORPCError` with the code the other plugin answered (`NOT_FOUND`, `FORBIDDEN`, ...). Catch it only where you have a real fallback:

```ts
import { ORPCError } from "@orpc/server";

try {
  return await catalog.getSystem({ systemId });
} catch (error) {
  if (error instanceof ORPCError && error.code === "NOT_FOUND") return undefined;
  throw error;
}
```

### Test it

`createTestPlugin` serves the procedures you mock and builds the clients your plugin declared:

```ts
import { createTestPlugin, mockApi } from "@checkstack/test-utils-backend";

const t = createTestPlugin({
  plugin,
  apis: [mockApi(CatalogApi, { listSystems: async () => ({ systems: [] }) })],
});
await t.boot();
```

## Call an external HTTP API

`coreServices.fetch` and the typed clients add your service token to the request, so they only reach this instance: they refuse any other host, also when a handler answers with a redirect. For an external API use the outbound network service. It applies the proxy and the trusted certificates an administrator configured, and adds no Checkstack header:

```ts
import { outboundNetworkRef } from "@checkstack/outbound-proxy-backend-api";

env.registerInit({
  deps: { network: outboundNetworkRef },
  init: async ({ network }) => {
    const externalFetch = network.externalFetch({
      userAgent: "acme-widget",
      timeoutMs: 10_000,
    });
    const client = new WidgetClient({ fetch: externalFetch });
  },
});
```

For a URL that a user typed (a webhook, a scrape target) use the [guarded fetch](/checkstack/developer-guide/security/guarded-fetch/), which also blocks internal addresses.

## Core services reference

Every key of `coreServices` is a dependency ANY backend plugin can request in `registerInit({ deps })`. The keys below are the complete set; the sections above cover calls between plugins. Services that let their holder act beyond one plugin's own data live in [`hostServices`](#host-services) instead. A plugin registers a resolver for a team-scopable resource with `env.registerResource`, and a readiness probe with `env.registerReadinessCheck`; neither needs a service.

| Key | Type | Use it for |
|-----|------|------------|
| `database` | `SafeDatabase` | The plugin's own scoped Drizzle database (see [Drizzle schema](/checkstack/developer-guide/backend/drizzle-schema/)). Injected as `database` in `init`. |
| `logger` | `Logger` | A plugin-scoped logger with `.child()` bindings. |
| `fetch` | `Fetch` | `forPlugin(pluginId)`: raw calls to another plugin's HTTP handlers on THIS instance. Adds your service token, so there is no call that takes a URL (see [Call an external HTTP API](#call-an-external-http-api)). |
| `auth` | `AuthService` | Authenticate a request, check access rules and object access, list accessible object ids. |
| `rpc` | `RpcService` | Register the plugin's router against its contract (`rpc.registerRouter`). |
| `rpcClient` | `RpcClient` | Typed backend-to-backend calls as the trusted service. |
| `capabilities` | `CapabilityRegistryService` | Read-only list of every capability the loaded plugins registered (`getAll()`). |
| `config` | `ConfigService` | Versioned config rows with an id you do not know in advance, secrets encrypted (see [Config service](/checkstack/developer-guide/backend/config-service/)). |
| `eventBus` | `EventBus` | Emit and subscribe to hooks across pods, bound to your plugin: `subscribe({ hook, listener, options? })`, `emit({ hook, payload, meta? })`, `emitLocal(...)`. Subscriptions are removed when the plugin is uninstalled (see [Hooks and events](/checkstack/developer-guide/backend/plugins/#hooks-and-events)). |
| `signalService` | `SignalService` | Push realtime signals to connected browsers (see [Signals](/checkstack/developer-guide/backend/signals/)). |
| `queueManager` | `QueueManager` | Create queues (see [Queue system](/checkstack/developer-guide/backend/queue-system/)). Queue backends register on `queueBackendExtensionPoint`. |
| `cacheManager` | `CacheManager` | The shared platform cache (see [Cache system](/checkstack/developer-guide/backend/cache-system/)). Cache backends register on `cacheBackendExtensionPoint`. |
| `settings` | `SettingsService` | Your plugin's own settings (see [Plugin settings](/checkstack/developer-guide/backend/settings/)). |
| `secrets`, `verification`, `gitopsLock`, `platformInfo` | see their pages | Secret resolution, verification codes, the GitOps lock and read-only platform facts. |
| `advisoryLock` | `AdvisoryLockService` | Postgres session-level advisory locks with connection affinity. |
| `rateLimiter` | `RateLimiterService` | Fixed-window rate limits shared by every pod: `take({ key, max, windowMs })` is one atomic Postgres upsert, so N concurrent callers on N pods get exactly `max` allowances. Keys are namespaced per plugin; windows up to one hour. Fails closed. See [Rate limiter](#rate-limiter). |
| `instanceRuntime` | `InstanceRuntime` | The instance namespace; prefix any state on shared infrastructure with it (see [Parallel instances](/checkstack/developer-guide/architecture/parallel-instances/)). |

## Rate limiter

`coreServices.rateLimiter` gives a plugin a fixed-window limit that holds across every pod. Use it instead of a counter in the plugin cache: a cache read-modify-write is not atomic, so two pods can both read "4 of 5" and both allow.

```ts
env.registerInit({
  deps: { rateLimiter: coreServices.rateLimiter },
  init: async ({ rateLimiter }) => {
    const verdict = await rateLimiter.take({
      key: `user:${userId}`,
      max: 10,
      windowMs: 60_000,
    });
    if (!verdict.allowed) {
      // verdict.retryAfterMs says when the window resets
    }
  },
});
```

- Each `take` is one `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` on the core `verification_rate_limits` table (the same primitive as [verification codes](/checkstack/developer-guide/backend/verification-codes/)), so concurrent takes queue on the row lock and exactly `max` are allowed.
- Keys are stored as `rate:<pluginId>:<key>`, so plugins cannot collide.
- `windowMs` is at most one hour (`RATE_LIMIT_MAX_WINDOW_MS`); the hourly verification sweep deletes windows that are over.
- A database error refuses the call (fails closed).
- In unit tests, use `createFakeRateLimiter()` from `@checkstack/test-utils-backend`.

## Host services

`hostServices` (from `@checkstack/backend-api/host`) is the privileged half of the platform's services. Each member lets its holder act across plugins: read every contract, impersonate a user or an application, install plugin code, read the loaded access rules, or run the WebSocket server. They are NOT in `coreServices`, so an ordinary plugin never sees them in autocomplete, and the host refuses to resolve them for a runtime-installed plugin.

| Key | Use it for |
|-----|------------|
| `contractRegistry` | The live map of every plugin contract (AI tool projection, API docs). |
| `resourceResolverRegistry` | The registry behind `env.registerResource(...).provide({ resolver })`; the auth plugin and navigation read names and run searches through it. |
| `pluginIntrospection` | Every loaded access rule, the anonymous-usable rule ids, the team-scopable resource kinds and the plugins that were renamed (the auth plugin, problem-gate validation). |
| `rpcClientAs({ applicationId })`, `rpcClientAsUser({ userId })` | Typed calls as a specific application, or as a user that trusted infrastructure has already verified. Both run through the full access-rule and team-scope enforcement; whoever can name an id through them acts as that principal. |
| `pluginInstallerRegistry`, `pluginArtifactStore` | Runtime plugin installation: per-source installers and the shared tarball store. |
| `wsRegistry` | Register a WebSocket route; the connection lives on the pod that accepted it. |
| `readinessRegistry` | The host's `/.checkstack/ready` registry. A plugin contributes through `env.registerReadinessCheck` instead. |
| `eventBus` | The unbound host event bus (`subscribe` names the owning `pluginId`) behind every plugin's `coreServices.eventBus`. A plugin never needs it. |

```ts
import { hostServices } from "@checkstack/backend-api/host";

env.registerInit({
  deps: { rpcClientAsUser: hostServices.rpcClientAsUser },
  init: async ({ rpcClientAsUser }) => {
    // A chat-platform click was signed by the provider and mapped to a linked user:
    const asUser = await rpcClientAsUser({ userId: "user-123" });
  },
});
```

> [!WARNING]
> A domain plugin must not import `@checkstack/backend-api/host`. The guard `scripts/backend-api-surface.test.ts` fails the build when a domain package or a `plugins/*` package does. If a normal plugin needs one of these abilities, the platform plugin that owns the capability offers a narrow service or extension point instead (for example, the platform reacts to the plugin's event and performs the privileged call itself).

The same entry point carries the host wiring that has no business in a plugin: instance runtime and advisory-lock construction, the scoped-database metrics, the settings plumbing, the outbound proxy and trust providers, encryption at rest and the plugin installer types. Script execution (`defaultEsmScriptRunner`, `defaultShellScriptRunner`, the sandbox policy) is a separate entry point, `@checkstack/backend-api/sandbox`.

### The live contract map

**Use for:** platform plugins that derive behavior from every plugin's contract (for example `ai-backend` projecting procedures into AI tools) without importing any plugin's `*-common` package. It is a [host service](#host-services), not part of `coreServices`.

```typescript
import { createBackendPlugin } from "@checkstack/backend-api";
import { hostServices } from "@checkstack/backend-api/host";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { contractRegistry: hostServices.contractRegistry },
      init: async ({ contractRegistry }) => {
        const sync = () => {
          for (const [pluginId, contract] of contractRegistry.getContracts()) {
            // walk `contract` procedures and read `~orpc.meta`
          }
        };
        sync();
        // Re-sync when a plugin registers or is removed at runtime.
        contractRegistry.onChange(sync);
      },
    });
  },
});
```

`getContracts()` returns the live `ReadonlyMap<string, AnyContractRouter>` keyed by plugin id; treat it as read-only. `onChange` fires when a plugin registers its router or is removed at runtime and returns an unsubscribe function.

## Smaller helpers

`@checkstack/backend-api` also exports these. None of them is a service: import them where you need them.

**Who is calling.** `resolveActor(context.user)` returns the `Actor` to put into a hook payload; without a user it is the system. `resolveCallerReadScope` answers "which objects may this caller read?" in a handler that filters by several resource types and so cannot declare one `listFilter` rule. It fails closed.

```ts
import { resolveActor, resolveCallerReadScope } from "@checkstack/backend-api";
import { catalogAccess } from "@checkstack/catalog-common";

const actor = resolveActor(context.user);
const systems = await resolveCallerReadScope({ context, rule: catalogAccess.system.read });
```

**Updates and searches.** An update field has three states: left out, `null` (clear it) and a value. `resolvePatchField` keeps them apart. `containsPattern` and `prefixPattern` build an `ILIKE` pattern in which `%` and `_` of the user's text match themselves; `escapeLikePattern` is the part they share.

```ts
import { containsPattern, resolvePatchField } from "@checkstack/backend-api";

const description = resolvePatchField({ value: input.description, cleared: null });
const pattern = containsPattern(input.search); // "50%" becomes "%50\\%%"
```

**A callback set later.** `createLateBoundHook` gives code that is built in many places one callback that you install once in `init`. `notify` never throws, so a failing callback cannot undo the write that caused it.

```ts
import { createLateBoundHook } from "@checkstack/backend-api";

const itemChanged = createLateBoundHook<{ itemId: string }>();

// in init
itemChanged.set(async ({ itemId }) => invalidateItem(itemId));

// anywhere in your services
await itemChanged.notify({ itemId });
```

**Percentiles over many samples.** A t-digest estimates percentiles without keeping every sample, and two digests can be merged. Store the serialized state, a flat list of numbers.

```ts
import { createTDigest, deserializeTDigest, serializeTDigest } from "@checkstack/backend-api";

const digest = createTDigest();
for (const latency of latencies) digest.push(latency);

const stored = serializeTDigest(digest); // number[]
const p95 = deserializeTDigest(stored).percentile(0.95);
```
