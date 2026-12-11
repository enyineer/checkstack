---
"@checkstack/problems-common": minor
"@checkstack/problems-backend": minor
"@checkstack/problems-frontend": minor
---

Make problem kinds easy to contribute and test.

- `deferProblemKind(kind, registration)` in `@checkstack/problems-backend`: a handle usable from `register()` whose calls wait until `registerOn(problemsExtensionPoint)` attaches the real one at the start of `init` (the plugin loader refuses `getExtensionPoint` in `register()`).
- `createInMemoryProblems(kind, registration)` (`@checkstack/problems-backend/src/testing`): a test handle backed by the same pure lifecycle as the Postgres store, calling the kind's `notify`.
- `staticGateFacts` and `canReadProblemOfKind` in `@checkstack/problems-common` for per-kind read-leak tests.
- `EvidenceFacts` in `@checkstack/problems-frontend`: a label and value list for evidence renderers that skips missing facts.
- A **Problems** tour chapter, and the **Manage problem settings** capability for `problems.settings.manage`.
