---
title: "Extension catalog: embed"
description: "Slots and extension points defined by the embed plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/embed-backend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `embed.widget`

Extension point so any plugin can contribute a widget to the embed platform. The platform owns the point; domain plugins (health checks, problems, incidents, maintenance, SLOs, ...) supply the declarations. See `.claude/rules/dependencies.md`.

- Export: `widgetExtensionPoint` from `@checkstack/embed-backend`
- Defined in: `core/embed-backend/src/widget-registry.ts`
- Interface: `WidgetExtensionPoint`

Interface (`WidgetExtensionPoint`):

```ts
/** Contribute a widget (its surface, appliesTo, data source and layout). */
register(declaration: WidgetDeclaration): void;
```

Usage:

```ts
import { widgetExtensionPoint } from "@checkstack/embed-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(widgetExtensionPoint).register(/* declaration: WidgetDeclaration */);
```
