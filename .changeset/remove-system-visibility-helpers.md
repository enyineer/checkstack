---
"@checkstack/catalog-common": major
---

Remove the unused system-visibility helpers.

BREAKING CHANGES:
- `filterIdsBySystemVisibility` and `canSeeBySystemVisibility` are removed from `@checkstack/catalog-common`. Visibility now follows the system's teams; use the catalog access helpers (`callerHasGlobalRule`, the instance-access modes) instead.
