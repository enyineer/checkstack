---
title: "Extension catalog: usage-reporting-backend-api"
description: "Slots and extension points defined by the usage-reporting-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/usage-reporting-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `usage-reporting.metric`

Contribute usage metrics (sizes, gauges, counters) to opt-in usage reporting.

- Export: `usageMetricsExtensionPoint` from `@checkstack/usage-reporting-backend-api`
- Defined in: `core/usage-reporting-backend-api/src/index.ts`
- Interface: `UsageMetricsExtensionPoint`

Interface (`UsageMetricsExtensionPoint`):

```ts
/** A size metric: the exact current count, bucketed by the platform. */
register(definition: { kind: "size" } & SizeMetricDefinition): void;
/** A gauge: current counts by id label, read when a report is built. */
register(definition: { kind: "gauge" } & FeatureGaugeDefinition): void;
/** A counter. Returns the handle to call `increment` on at runtime. */
register(definition: { kind: "counter" } & FeatureCounterDefinition): UsageCounter;
```

Usage:

```ts
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(usageMetricsExtensionPoint).register(definition); // definition: { kind: "size" } & SizeMetricDefinition
```
