---
"@checkstack/common": major
"@checkstack/backend-api": major
"@checkstack/backend": major
"@checkstack/drizzle-helper": major
---

Contract baseline for the 1.0 plugin API.

BREAKING CHANGES:
- `RegistryDefinition` gains optional `docsUrl`, `category`, `order`, `deprecated`, `stability`, `since`, `keywords` and `capabilities`, plus `toRegistryMetaDto` and `compareRegistryEntries`. `order` is the one ordering name platform-wide.
- New `ConnectionTestOutcome` / `connectionTestResultSchema` / `runConnectionTest` in `@checkstack/common` replace the four ad-hoc test-connection result shapes (`{success}` in integrations is now `{ok}`; `AuthStrategyTestResult` is removed).
- New qualified-id helpers (`qualifyId`, `assertQualifiedBy`, `parseQualifiedId`, `qualifiedIdSchema`) and `qualifyIdsSql` in `@checkstack/drizzle-helper` for append-only id-qualifying migrations.
- New `createOwnedRegistry` / `createOwnedList` in `@checkstack/backend-api`: duplicate registrations now throw naming both plugins (they used to overwrite or keep the first), and the plugin manager removes a plugin's contributions from every registry on uninstall.
- `ConfigRegistryValidator` gains `configOf` so the AI dry run honours config migrations.
- The `DEFINED_*` and widget brand symbols use `Symbol.for(...)`.
