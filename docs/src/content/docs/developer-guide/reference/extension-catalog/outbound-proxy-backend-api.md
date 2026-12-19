---
title: "Extension catalog: outbound-proxy-backend-api"
description: "Slots and extension points defined by the outbound-proxy-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/outbound-proxy-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `outbound-proxy.pinned-artifacts`

Features describe the artifacts they pin, so an admin can export one offline bundle (manifest + download script) for an air-gapped install.

- Export: `pinnedArtifactExtensionPoint` from `@checkstack/outbound-proxy-backend-api`
- Defined in: `core/outbound-proxy-backend-api/src/artifacts.ts`
- Interface: `PinnedArtifactExtensionPoint`

Interface (`PinnedArtifactExtensionPoint`):

```ts
/** Throws, naming both plugins, when the id is already registered. */
register(provider: PinnedArtifactProvider): void;
/** Drop one of this plugin's providers; a no-op for an unknown id. */
unregister(args: { id: string }): void;
```

Usage:

```ts
import { pinnedArtifactExtensionPoint } from "@checkstack/outbound-proxy-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(pinnedArtifactExtensionPoint).register(/* provider: PinnedArtifactProvider */);
```
