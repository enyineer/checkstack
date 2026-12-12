---
title: "Extension catalog: secrets"
description: "Slots and extension points defined by the secrets plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/secrets-backend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `secrets.backend`

Register a secret backend (built-in encrypted store, Vault, ...) that resolves secret values.

- Export: `secretBackendExtensionPoint` from `@checkstack/secrets-backend`
- Defined in: `core/secrets-backend/src/secret-backend.ts`
- Interface: `SecretBackendExtensionPoint`

Interface (`SecretBackendExtensionPoint`):

```ts
register(backend: SecretBackend): void;
```

Usage:

```ts
import { secretBackendExtensionPoint } from "@checkstack/secrets-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(secretBackendExtensionPoint).register(/* backend: SecretBackend */);
```

### `secrets.reference`

Report the `${{ secrets.NAME }}` references a plugin stores, so secret usage can be listed and checked before deletion.

- Export: `secretReferenceExtensionPoint` from `@checkstack/secrets-backend`
- Defined in: `core/secrets-backend/src/secret-reference.ts`
- Interface: `SecretReferenceExtensionPoint`

Interface (`SecretReferenceExtensionPoint`):

```ts
register(contributor: SecretReferenceContributor): void;
```

Usage:

```ts
import { secretReferenceExtensionPoint } from "@checkstack/secrets-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(secretReferenceExtensionPoint).register(/* contributor: SecretReferenceContributor */);
```
