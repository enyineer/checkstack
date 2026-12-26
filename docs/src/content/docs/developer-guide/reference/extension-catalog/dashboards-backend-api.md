---
title: "Extension catalog: dashboards-backend-api"
description: "Slots and extension points defined by the dashboards-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/dashboards-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `dashboards.block`

Register a dashboard building block (a data source or widget) so AI agents can discover it and drafted dashboards are validated.

- Export: `dashboardBlockExtensionPoint` from `@checkstack/dashboards-backend-api`
- Defined in: `core/dashboards-backend-api/src/building-blocks.ts`
- Interface: `DashboardBlockExtensionPoint`

Interface (`DashboardBlockExtensionPoint`):

```ts
register<Q extends DataSourceQuery>(block: DashboardDataSourceBlock<Q> | DashboardWidgetBlock): void;
```

Usage:

```ts
import { dashboardBlockExtensionPoint } from "@checkstack/dashboards-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(dashboardBlockExtensionPoint).register(block); // block: DashboardDataSourceBlock<Q> | DashboardWidgetBlock
```
