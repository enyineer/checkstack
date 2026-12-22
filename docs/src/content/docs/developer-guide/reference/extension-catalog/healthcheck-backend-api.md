---
title: "Extension catalog: healthcheck-backend-api"
description: "Slots and extension points defined by the healthcheck-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/healthcheck-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `healthcheck.collector`

Register a health-check collector, an extra metric probe that runs inside a check's transport.

- Export: `healthCheckCollectorExtensionPoint` from `@checkstack/healthcheck-backend-api`
- Defined in: `core/healthcheck-backend-api/src/collector-registry.ts`
- Interface: `HealthCheckCollectorExtensionPoint`

Interface (`HealthCheckCollectorExtensionPoint`):

```ts
/** Contribute a collector. Returns a handle whose `dispose()` withdraws it again. */
register<TClient extends TransportClient<unknown, unknown>, TConfig, TResult, TAggregatedFields extends AggregatedResultShape, >(collector: CollectorStrategy<TClient, TConfig, TResult, TAggregatedFields>): { dispose(): void; };
```

Usage:

```ts
import { healthCheckCollectorExtensionPoint } from "@checkstack/healthcheck-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(healthCheckCollectorExtensionPoint).register(/* collector: CollectorStrategy<TClient, TConfig, TResult, TAggregatedFields> */);
```

### `healthcheck.strategy`

Register a health-check strategy, a kind of check (HTTP, TCP, SQL, ...) with its config schema and transport.

- Export: `healthCheckStrategyExtensionPoint` from `@checkstack/healthcheck-backend-api`
- Defined in: `core/healthcheck-backend-api/src/health-check.ts`
- Interface: `HealthCheckStrategyExtensionPoint`

Interface (`HealthCheckStrategyExtensionPoint`):

```ts
/** Contribute a strategy. Returns a handle whose `dispose()` withdraws it again (stored checks of that kind then report a missing strategy until it is registered anew). */
register<TConfig extends BaseStrategyConfig, TClient extends TransportClient<never, unknown>, TResult, TAggregatedFields extends AggregatedResultShape, >(strategy: HealthCheckStrategy<TConfig, TClient, TResult, TAggregatedFields>): { dispose(): void };
```

Usage:

```ts
import { healthCheckStrategyExtensionPoint } from "@checkstack/healthcheck-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(healthCheckStrategyExtensionPoint).register(/* strategy: HealthCheckStrategy<TConfig, TClient, TResult, TAggregatedFields> */);
```

### `healthcheck.template`

Add templates to a health-check strategy another plugin owns. A template is a preset: a filled-in config plus starting rules, offered when somebody creates a check ("Elasticsearch cluster health" for the HTTP strategy).

- Export: `healthCheckTemplateExtensionPoint` from `@checkstack/healthcheck-backend-api`
- Defined in: `core/healthcheck-backend-api/src/health-check.ts`
- Interface: `HealthCheckTemplateExtensionPoint`

Interface (`HealthCheckTemplateExtensionPoint`):

```ts
/** Offer `templates` for the strategy `strategyId`. Template ids must be unique within that strategy (a clash with the strategy's own template wins for the strategy). Returns a handle that withdraws them again. */
registerTemplates(args: { strategyId: string; templates: ReadonlyArray<StrategyTemplate>; }): { dispose(): void };
```

Usage:

```ts
import { healthCheckTemplateExtensionPoint } from "@checkstack/healthcheck-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(healthCheckTemplateExtensionPoint).registerTemplates(/* args: { strategyId: string; templates: ReadonlyArray<StrategyTemplate>; } */);
```
