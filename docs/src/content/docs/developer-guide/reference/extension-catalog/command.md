---
title: "Extension catalog: command"
description: "Slots and extension points defined by the command plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/command-backend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `command.searchProvider`

Contribute commands, search results and settings pages to the command palette and the `command.findSettings` agent tool.

- Export: `searchProviderExtensionPoint` from `@checkstack/command-backend`
- Defined in: `core/command-backend/src/registry.ts`
- Interface: `SearchProviderExtensionPoint`

Interface (`SearchProviderExtensionPoint`):

```ts
register(contribution: RegisterSearchProviderOptions): void;
```

Usage:

```ts
import { searchProviderExtensionPoint } from "@checkstack/command-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(searchProviderExtensionPoint).register(/* contribution: RegisterSearchProviderOptions */);
```
