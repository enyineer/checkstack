---
"@checkstack/common": major
"@checkstack/backend-api": major
"@checkstack/auth-backend-api": major
"@checkstack/secrets-backend": major
"@checkstack/backend": patch
"@checkstack/ai-backend": patch
"@checkstack/ai-common": patch
"@checkstack/auth-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/integration-backend": patch
"@checkstack/storage-backend": patch
"@checkstack/test-utils-backend": patch
"@checkstack/auth-github-backend": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
---

Secrets are protected wherever a config schema puts them.

SECURITY: a secret below the top level of a stored config, or behind an `.optional()` or `.default()` group, could be stored in the clear and returned by reads. In shipped plugins this affected the custom CA certificate of the LDAP sign-in method (`tlsOptions.ca`), a legacy Vault credential in the settings of the secrets platform, and the pre-migration backup of integration connections, which held whole configs with their credentials in the clear.

One walk now encrypts, decrypts, redacts, merges and lists the secrets of every stored config, in nested objects, arrays, records, tuples, unions, intersections, pipes and every wrapper. It fails closed: a value that does not fit its schema is left out of a read and refused by a write.

What happens on upgrade: nothing has to be entered or saved again. Values stored in the clear keep working and are encrypted in place shortly after the start (ten minutes later, so pods of the previous version keep working during a rolling upgrade). Backups of integration connections are encrypted at the start and deleted with their connection.

An array item keeps its secret when it has the same `id` or is unchanged. Otherwise the save asks for the value again instead of guessing: one item's secret is never attached to another. Switching a sign-in type or another variant asks again, too.

BREAKING CHANGES:
- `@checkstack/common`: `secretFieldNames` is removed. Use `topLevelSecretFields({ schema, label })`, which refuses a nested secret, or `secretSchemaPaths(schema)`.
- `@checkstack/backend-api`: `storedSecretFieldsOf` returns dotted paths (`auth.password`, `hooks.0.token`), not only top-level names. `ConfigService.set` takes `complete: true` to store data as given; without it an unclear secret throws a `SecretReentryError`. `ConfigService` implementations (test doubles) should use `createMemoryConfig` from `@checkstack/test-utils-backend`.
- `@checkstack/secrets-backend`: `mergeSecretFields` and `listPopulatedSecretKeys` are removed. Use `mergeConfigSecrets` and `storedSecretFieldsOf` from `@checkstack/backend-api`.
- `@checkstack/auth-backend-api`: `mergeStoredSecrets` is removed. Use `mergeConfigSecrets({ schema, incoming, stored })` from `@checkstack/backend-api`.
