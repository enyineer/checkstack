---
"@checkstack/healthcheck-common": major
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": patch
---

BREAKING CHANGES:

- `healthcheck.getConfiguration`, `healthcheck.getRunById` and `healthcheck.getRunCaptures` answer an explicit `null` for a missing or unreadable record instead of an empty response body (like `catalog.getSystem`). Their output types are now `T | null` instead of `T | undefined`: clients that compared the result to `undefined` must check for `null` (or use a falsy check). A guard fails when a `get*` or `find*` procedure declares an optional output.

Fix: `healthcheck.updateConfiguration` silently dropped unknown strategy and collector config fields (create already rejected them). An update that changes the strategy config or the collector list is now validated against the same strict schemas as a create and refused with a BAD_REQUEST naming the unknown key. Edits that touch neither (rename, pause, interval) are not re-validated. The delete and disassociate docs now state that they succeed for a missing target.
