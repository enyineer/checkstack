---
title: "Extension catalog: backend-api"
description: "Slots and extension points defined by the backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `ai.configRegistryValidator`

Contribute the validator of a config registry your plugin owns. Every `registryConfig` marker in a contract needs exactly one validator (`scripts/registry-config-validators.test.ts` enforces it).

- Export: `configRegistryValidatorExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/config-registry-validator.ts`
- Interface: `ConfigRegistryValidatorExtensionPoint`

Interface (`ConfigRegistryValidatorExtensionPoint`):

```ts
register(validator: ConfigRegistryValidator): void;
```

Usage:

```ts
import { configRegistryValidatorExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(configRegistryValidatorExtensionPoint).register(/* validator: ConfigRegistryValidator */);
```

### `cache.backend`

Register a cache backend (in-memory, Redis, ...) that the cache manager can select.

- Export: `cacheBackendExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/infrastructure-extension-points.ts`
- Interface: `CacheBackendExtensionPoint`

Interface (`CacheBackendExtensionPoint`):

```ts
register(plugin: CachePlugin<unknown>): void;
```

Usage:

```ts
import { cacheBackendExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(cacheBackendExtensionPoint).register(/* plugin: CachePlugin<unknown> */);
```

### `core.publicHost`

Register a resolver that maps a custom-domain Host header to a public surface (for example a status page).

- Export: `publicHostResolverExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/public-host.ts`
- Interface: `PublicHostResolverExtensionPoint`

Interface (`PublicHostResolverExtensionPoint`):

```ts
register(resolver: PublicHostResolver): void;
```

Usage:

```ts
import { publicHostResolverExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(publicHostResolverExtensionPoint).register(/* resolver: PublicHostResolver */);
```

### `core.publicPath`

Declare a same-origin path prefix whose pages are public and render through the lean public bundle.

- Export: `publicPathExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/public-path.ts`
- Interface: `PublicPathExtensionPoint`

Interface (`PublicPathExtensionPoint`):

```ts
/** Declare a path prefix (e.g. `/statuspage/view`) whose pages are public and must render via the lean public bundle. A request whose pathname equals the prefix or starts with `${prefix}/` is treated as public. */
register(def: { pathPrefix: string }): void;
```

Usage:

```ts
import { publicPathExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(publicPathExtensionPoint).register(/* def: { pathPrefix: string } */);
```

### `healthcheck.collector`

Register a health-check collector, an extra metric probe that runs inside a check's transport.

- Export: `healthCheckCollectorExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/collector-registry.ts`
- Interface: `HealthCheckCollectorExtensionPoint`

Interface (`HealthCheckCollectorExtensionPoint`):

```ts
register(collector: CollectorStrategy<TransportClient<unknown, unknown>>): void;
```

Usage:

```ts
import { healthCheckCollectorExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(healthCheckCollectorExtensionPoint).register(/* collector: CollectorStrategy<TransportClient<unknown, unknown>> */);
```

### `healthcheck.strategy`

Register a health-check strategy, a kind of check (HTTP, TCP, SQL, ...) with its config schema and transport.

- Export: `healthCheckStrategyExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/health-check.ts`
- Interface: `HealthCheckStrategyExtensionPoint`

Interface (`HealthCheckStrategyExtensionPoint`):

```ts
register<S extends HealthCheckStrategy>(strategy: S): void;
```

Usage:

```ts
import { healthCheckStrategyExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(healthCheckStrategyExtensionPoint).register(/* strategy: S */);
```

### `notification.acknowledgeAction`

Register an acknowledge action a notification can offer as a button, executed as the clicking user.

- Export: `notificationAcknowledgeActionExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/notification-acknowledge.ts`
- Interface: `NotificationAcknowledgeActionExtensionPoint`

Interface (`NotificationAcknowledgeActionExtensionPoint`):

```ts
register<TParams>(action: NotificationAcknowledgeAction<TParams>): void;
```

Usage:

```ts
import { notificationAcknowledgeActionExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(notificationAcknowledgeActionExtensionPoint).register(/* action: NotificationAcknowledgeAction<TParams> */);
```

### `notification.resourceAccess`

Register a resolver that decides who may receive or follow notifications about a plugin's resource type. Owned by notification-backend.

- Export: `notificationResourceAccessExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/notification-resource-access.ts`
- Interface: `NotificationResourceAccessExtensionPoint`

Interface (`NotificationResourceAccessExtensionPoint`):

```ts
register(resolver: NotificationResourceAccessResolver): void;
```

Usage:

```ts
import { notificationResourceAccessExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(notificationResourceAccessExtensionPoint).register(/* resolver: NotificationResourceAccessResolver */);
```

### `queue.backend`

Register a queue backend (in-memory, BullMQ, ...) that the queue manager can select.

- Export: `queueBackendExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/infrastructure-extension-points.ts`
- Interface: `QueueBackendExtensionPoint`

Interface (`QueueBackendExtensionPoint`):

```ts
register(plugin: QueuePlugin<unknown>): void;
```

Usage:

```ts
import { queueBackendExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(queueBackendExtensionPoint).register(/* plugin: QueuePlugin<unknown> */);
```
