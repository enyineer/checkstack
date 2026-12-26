---
"@checkstack/problems-frontend": major
---

Remove `EvidenceFacts` and `useHomeScopeSystemIds` from the public exports; drop the unused `@checkstack/triage-common` dependency.

BREAKING CHANGES:

- `EvidenceFacts` is removed: use `FactList` from `@checkstack/ui` (same props, `facts`).
- `useHomeScopeSystemIds` is removed: import it from `@checkstack/triage-common`.
