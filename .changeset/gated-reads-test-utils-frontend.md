---
"@checkstack/test-utils-frontend": major
---

Personas run the same procedure evaluator as the real access API, so a test can no longer admit a caller the app refuses (or crashes on). `renderPlugin` serves a session (`auth.api`) derived from the persona.

BREAKING CHANGES:
- `createGateHarness`'s fake clients serve `useGatedQuery` as a `GatedRead` (ready from `setQueryData`, loading without an answer, failed for an `Error` value, denied without access) and no longer have `useQuery`.
