# Secrets Backend API

The backend contract of the Secrets platform: what OTHER plugins' backends
import to work with it. It holds extension points and contributor interfaces
plus the pure helpers a contributor needs, and no implementation.

## Why a separate package

A plugin's `*-backend` never depends on another plugin's `*-backend`. A plugin
that contributes a secret backend (the local encrypted store, Vault, your own
store) or reports where it stores `${{ secrets.NAME }}` references depends on
`@checkstack/secrets-backend-api` instead. The resolver, the admin service and
the router stay in `@checkstack/secrets-backend`.

## Structure

- `src/secret-backend.ts` - `SecretBackend` (a `RegistryDefinition`) and `secretBackendExtensionPoint`
- `src/secret-reference.ts` - `SecretReferenceContributor` and `secretReferenceExtensionPoint`
- `src/reference-candidates.ts` - pure helpers that scan a config value for references

## Rules

- Depend only on `@checkstack/backend-api`, `@checkstack/common`, this plugin's
  `@checkstack/secrets-common` and `zod`. Never on a `*-backend` or
  `*-frontend` package: `checkstack-scripts doctor` fails when you do.
- Never move implementation code here. If a type needs a service class, declare
  an interface in this package and let `@checkstack/secrets-backend` implement it.

## Usage

```ts
import { secretBackendExtensionPoint } from "@checkstack/secrets-backend-api";

env.getExtensionPoint(secretBackendExtensionPoint).register(myBackend);
```
