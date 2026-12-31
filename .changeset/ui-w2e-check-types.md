---
"@checkstack/healthcheck-backend-api": major
"@checkstack/healthcheck-common": major
"@checkstack/satellite-common": major
---

**Test now** and a saved run decide health through the same code. `decidingRules` in `@checkstack/healthcheck-common` combines the rules a check item derives from its own steps, the rules somebody wrote and the default rules of its type, for a run, for a test and for the editor's live grading. Before, a multi-step check could show "Passed" in a test and be Down once saved.

New: `stepTimeNotes` says when steps may take longer than the whole check. `readinessText` in `@checkstack/satellite-common` says why a location cannot run a check type, with the location's name in it.

BREAKING CHANGES:

- A health check strategy declares `connectionIsTheCheck` (does connecting alone test something?) and `example` ("a DNS record", to follow "for example"). The strategy DTO carries both.
- A strategy's `readiness()` answers `{ ready: false, code: "missing" | "unsafe", needs, reason }`. `needs` is the missing thing as a noun ("browser"). Screens build their sentence with `readinessText` instead of showing `reason`.
- A template can name its own group in `category` when it does not belong to its strategy's.
