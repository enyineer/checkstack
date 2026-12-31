---
title: "Extension catalog: status-page-backend-api"
description: "Slots and extension points defined by the status-page-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/status-page-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `statuspage.widgetType`

Register a status page widget type owned by a domain plugin.

- Export: `statusWidgetTypeExtensionPoint` from `@checkstack/status-page-backend-api`
- Defined in: `core/status-page-backend-api/src/widgets.ts`
- Interface: `StatusWidgetTypeExtensionPoint`

Interface (`StatusWidgetTypeExtensionPoint`):

```ts
/** Register a widget built with `defineWidgetType`. */
register(definition: WidgetTypeRegistration): void;
```

Usage:

```ts
import { statusWidgetTypeExtensionPoint } from "@checkstack/status-page-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(statusWidgetTypeExtensionPoint).register(definition); // definition: WidgetTypeRegistration
```
