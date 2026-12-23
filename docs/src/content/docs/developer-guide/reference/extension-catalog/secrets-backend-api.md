---
title: "Extension catalog: secrets-backend-api"
description: "Slots and extension points defined by the secrets-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/secrets-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `secrets.backend`

Register a secret backend (built-in encrypted store, Vault, ...) that resolves secret values. A secret-backend plugin depends on this package only, never on `@checkstack/secrets-backend`.

- Export: `secretBackendExtensionPoint` from `@checkstack/secrets-backend-api`
- Defined in: `core/secrets-backend-api/src/secret-backend.ts`
- Interface: `SecretBackendExtensionPoint`

Interface (`SecretBackendExtensionPoint`):

```ts
register(backend: SecretBackend): void;
```

Usage:

```ts
import { secretBackendExtensionPoint } from "@checkstack/secrets-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(secretBackendExtensionPoint).register(backend); // backend: SecretBackend
```

### `secrets.reference`

Report the `${{ secrets.NAME }}` references a plugin stores, so secret usage can be listed and checked before deletion.

- Export: `secretReferenceExtensionPoint` from `@checkstack/secrets-backend-api`
- Defined in: `core/secrets-backend-api/src/secret-reference.ts`
- Interface: `SecretReferenceExtensionPoint`

Interface (`SecretReferenceExtensionPoint`):

```ts
register(contributor: SecretReferenceContributor): void;
```

Usage:

```ts
import { secretReferenceExtensionPoint } from "@checkstack/secrets-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(secretReferenceExtensionPoint).register(contributor); // contributor: SecretReferenceContributor
```
