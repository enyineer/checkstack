---
title: "Extension catalog: script-packages"
description: "Slots and extension points defined by the script-packages plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/script-packages-backend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `script-packages.blobStore`

Register a blob store backend that holds installed script package bytes.

- Export: `blobStoreExtensionPoint` from `@checkstack/script-packages-backend`
- Defined in: `core/script-packages-backend/src/blob-store.ts`
- Interface: `BlobStoreExtensionPoint`

Interface (`BlobStoreExtensionPoint`):

```ts
register(store: BlobStore): void;
```

Usage:

```ts
import { blobStoreExtensionPoint } from "@checkstack/script-packages-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(blobStoreExtensionPoint).register(/* store: BlobStore */);
```
