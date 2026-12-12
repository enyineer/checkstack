---
title: "Extension catalog: embed"
description: "Slots and extension points defined by the embed plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/embed-backend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `embed.entityLink`

Extension point so a host plugin can resolve its entity refs to systems.

- Export: `entityLinkProviderExtensionPoint` from `@checkstack/embed-backend`
- Defined in: `core/embed-backend/src/entity-links.ts`
- Interface: `EntityLinkProviderExtensionPoint`

Interface (`EntityLinkProviderExtensionPoint`):

```ts
/** Contribute an entity-link provider. */
register(provider: EntityLinkProvider): void;
```

Usage:

```ts
import { entityLinkProviderExtensionPoint } from "@checkstack/embed-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(entityLinkProviderExtensionPoint).register(/* provider: EntityLinkProvider */);
```

### `embed.widget`

Extension point so any plugin can contribute a widget to the embed platform. The platform owns the point; domain plugins (health checks, problems, incidents, maintenance, SLOs, dashboards, ...) supply the declarations. See `.claude/rules/dependencies.md`.

- Export: `widgetExtensionPoint` from `@checkstack/embed-backend`
- Defined in: `core/embed-backend/src/widget-registry.ts`
- Interface: `WidgetExtensionPoint`

Interface (`WidgetExtensionPoint`):

```ts
/** Contribute a widget built with `defineEmbedWidget`. */
register(registration: EmbedWidgetRegistration): void;
```

Usage:

```ts
import { widgetExtensionPoint } from "@checkstack/embed-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(widgetExtensionPoint).register(/* registration: EmbedWidgetRegistration */);
```
