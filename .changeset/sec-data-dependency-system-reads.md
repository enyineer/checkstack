---
"@checkstack/dependency-common": minor
"@checkstack/dependency-backend": patch
"@checkstack/catalog-backend": major
---

Authorize the per-system dependency reads on the system they are keyed by.

`listSystemDependencies` and `getWarningsForSystem` were gated `{ by: "id" }` on the dependency type with a system id, so a team member of the system got a 403 and a global dependency reader could read a team-private system's edges. They are now `parent` on `catalog.system`. Warnings (`getWarningsForSystem`, `getBulkWarnings`) are derived only from edges whose systems the caller can read, so an unreadable upstream's name never appears.

BREAKING CHANGES:
- `SystemHubSourceAccess` no longer has the `{ kind: "rule", rule }` variant (it checked a system id against the feature's own type, the same bug). Use `{ kind: "system", rule }`.
