---
title: "Extension catalog: catalog-backend-api"
description: "Slots and extension points defined by the catalog-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/catalog-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `catalog.systemHub`

Contribute a source to the system hub: the situation and recent-activity slices shown for a system.

- Export: `systemHubExtensionPoint` from `@checkstack/catalog-backend-api`
- Defined in: `core/catalog-backend-api/src/system-hub.ts`
- Interface: `SystemHubExtensionPoint`

Interface (`SystemHubExtensionPoint`):

```ts
register(contributor: SystemHubContributor): void;
```

Usage:

```ts
import { systemHubExtensionPoint } from "@checkstack/catalog-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(systemHubExtensionPoint).register(contributor); // contributor: SystemHubContributor
```
