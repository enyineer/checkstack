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
/** Contribute a collector. It leaves when the plugin is uninstalled. */
register<TClient extends TransportClient<unknown, unknown>, TConfig, TResult, TAggregatedFields extends AggregatedResultShape, >(collector: CollectorStrategy<TClient, TConfig, TResult, TAggregatedFields>): void;
```

Usage:

```ts
import { healthCheckCollectorExtensionPoint } from "@checkstack/healthcheck-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(healthCheckCollectorExtensionPoint).register(collector); // collector: CollectorStrategy<TClient, TConfig, TResult, TAggregatedFields>
```

### `healthcheck.strategy`

Register a health-check strategy, a kind of check (HTTP, TCP, SQL, ...) with its config schema and transport.

- Export: `healthCheckStrategyExtensionPoint` from `@checkstack/healthcheck-backend-api`
- Defined in: `core/healthcheck-backend-api/src/health-check.ts`
- Interface: `HealthCheckStrategyExtensionPoint`

Interface (`HealthCheckStrategyExtensionPoint`):

```ts
/** Contribute a strategy. It leaves when the plugin is uninstalled; stored checks of that kind then report a missing strategy until it is back. */
register<TConfig extends BaseStrategyConfig, TClient extends TransportClient<never, unknown>, TResult, TAggregatedFields extends AggregatedResultShape, >(strategy: HealthCheckStrategy<TConfig, TClient, TResult, TAggregatedFields>): void;
```

Usage:

```ts
import { healthCheckStrategyExtensionPoint } from "@checkstack/healthcheck-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(healthCheckStrategyExtensionPoint).register(strategy); // strategy: HealthCheckStrategy<TConfig, TClient, TResult, TAggregatedFields>
```

### `healthcheck.template`

Add templates to a health-check strategy another plugin owns. A template is a preset: a filled-in config plus starting rules, offered when somebody creates a check ("Elasticsearch cluster health" for the HTTP strategy).

- Export: `healthCheckTemplateExtensionPoint` from `@checkstack/healthcheck-backend-api`
- Defined in: `core/healthcheck-backend-api/src/health-check.ts`
- Interface: `HealthCheckTemplateExtensionPoint`

Interface (`HealthCheckTemplateExtensionPoint`):

```ts
/** Offer `templates` for the strategy `strategyId`. Template ids must be unique within that strategy (a clash with the strategy's own template wins for the strategy). */
register(args: { strategyId: string; templates: ReadonlyArray<StrategyTemplate>; }): void;
```

Usage:

```ts
import { healthCheckTemplateExtensionPoint } from "@checkstack/healthcheck-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(healthCheckTemplateExtensionPoint).register(args); // args: { strategyId: string; templates: ReadonlyArray<StrategyTemplate>; }
```
