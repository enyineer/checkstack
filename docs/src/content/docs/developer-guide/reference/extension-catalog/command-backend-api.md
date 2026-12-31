---
title: "Extension catalog: command-backend-api"
description: "Slots and extension points defined by the command-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/command-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `command.searchProvider`

Contribute command palette search results (entities, pages, settings) that the palette and the `command.findSettings` agent tool query.

- Export: `searchProviderExtensionPoint` from `@checkstack/command-backend-api`
- Defined in: `core/command-backend-api/src/index.ts`
- Interface: `SearchProviderExtensionPoint`

Interface (`SearchProviderExtensionPoint`):

```ts
register(contribution: RegisterSearchProviderOptions): void;
```

Usage:

```ts
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(searchProviderExtensionPoint).register(contribution); // contribution: RegisterSearchProviderOptions
```
