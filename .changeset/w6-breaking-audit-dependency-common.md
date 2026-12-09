---
"@checkstack/dependency-common": minor
---

Breaking-change audit for `@checkstack/dependency-common` routes (the procedure renames are listed in the catalog API sweep changeset).

BREAKING CHANGES:

- `dependencyRoutes.routes.systemDependencies` (`/dependency/system/:systemId`) is removed. The system page's Dependencies tab replaces it: link to `resolveRoute(catalogRoutes.routes.systemTab, { systemId, tab: SystemTabIds.dependencies })` (`/systems/:systemId/dependencies`). The old URL still redirects there.
