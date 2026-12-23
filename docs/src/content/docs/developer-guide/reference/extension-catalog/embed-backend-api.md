---
title: "Extension catalog: embed-backend-api"
description: "Slots and extension points defined by the embed-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/embed-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `embed.entityLink`

Extension point so a host plugin can resolve its entity refs to subjects.

- Export: `entityLinkProviderExtensionPoint` from `@checkstack/embed-backend-api`
- Defined in: `core/embed-backend-api/src/entity-links.ts`
- Interface: `EntityLinkProviderExtensionPoint`

Interface (`EntityLinkProviderExtensionPoint`):

```ts
/** Contribute an entity-link provider. */
register(provider: EntityLinkProvider): void;
```

Usage:

```ts
import { entityLinkProviderExtensionPoint } from "@checkstack/embed-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(entityLinkProviderExtensionPoint).register(provider); // provider: EntityLinkProvider
```

### `embed.widget`

Extension point so any plugin can contribute a widget to the embed platform. The platform owns the point; domain plugins (health checks, problems, incidents, maintenance, SLOs, dashboards, ...) supply the declarations. A widget id must be qualified by the contributing plugin (`<pluginId>.<id>`); a duplicate id throws naming both plugins.

- Export: `widgetExtensionPoint` from `@checkstack/embed-backend-api`
- Defined in: `core/embed-backend-api/src/widgets.ts`
- Interface: `WidgetExtensionPoint`

Interface (`WidgetExtensionPoint`):

```ts
/** Contribute a widget built with `defineEmbedWidget`. */
register(registration: EmbedWidgetRegistration): void;
```

Usage:

```ts
import { widgetExtensionPoint } from "@checkstack/embed-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(widgetExtensionPoint).register(registration); // registration: EmbedWidgetRegistration
```
