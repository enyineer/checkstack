---
title: "Extension catalog: storage-backend-api"
description: "Slots and extension points defined by the storage-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/storage-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `storage.adapter`

Contribute a storage adapter (S3-compatible storage, a local folder, Postgres, ...). Build it with `defineStorageAdapter` and register it from the plugin's `init`; the registration is buffered, so load order does not matter. An adapter plugin depends on this package only, never on `@checkstack/storage-backend`.

- Export: `storageAdapterExtensionPoint` from `@checkstack/storage-backend-api`
- Defined in: `core/storage-backend-api/src/index.ts`
- Interface: `StorageAdapterExtensionPoint`

Interface (`StorageAdapterExtensionPoint`):

```ts
register(adapter: RegisteredStorageAdapter): void;
```

Usage:

```ts
import { storageAdapterExtensionPoint } from "@checkstack/storage-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(storageAdapterExtensionPoint).register(adapter); // adapter: RegisteredStorageAdapter
```
