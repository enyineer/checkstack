---
"@checkstack/secrets-backend-api": minor
---

New package: the contract other plugins use to contribute to the Secrets platform. `SecretBackend` is now a `RegistryDefinition` (`label` / `description` as `Text`, `icon`, `config` as a `Versioned`, declared `capabilities: { write, default, versions, rotate }`, paginated `list({ cursor, limit })`, `get` returning `{ value, version?, expiresAt? }`, optional `dispose`, `connection` for the connection form) with `secretBackendExtensionPoint`, and `SecretReferenceContributor` (`kindLabel` is `Text`) with `secretReferenceExtensionPoint` and the pure `collectSecretReferenceCandidates` helper. Backend and reference-contributing plugins depend on this package instead of `@checkstack/secrets-backend`.
