---
"@checkstack/catalog-backend": major
---

Move the catalog's cross-plugin backend contract into `@checkstack/catalog-backend-api` so domain plugins no longer depend on the catalog backend.

BREAKING CHANGES:
- `systemHubExtensionPoint`, `systemHubChangeHook`, `SystemHubChangeHook`, `SystemHubContributor`, `SystemHubExtensionPoint`, `SystemHubReadContext`, `SystemHubResult`, `SystemHubSourceAccess`, `SystemHubStatusPart` and `SystemSituationPart` are no longer exported from `@checkstack/catalog-backend`. Import them from `@checkstack/catalog-backend-api`.
- `situationRelay`, `withSystemSituationRelay` and `SituationRelay` moved to `@checkstack/catalog-backend-api`.
- `catalogHooks` moved to `@checkstack/catalog-backend-api`.
- `CATALOG_SYSTEM_ENTITY_KIND` moved to `@checkstack/catalog-backend-api` (which also exports `CATALOG_GROUP_ENTITY_KIND`).
