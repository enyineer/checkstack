---
"@checkstack/healthcheck-backend": patch
---

The status-run row rule now has one source: `getAggregatedHistory` decides through `status-run-scope.ts` like run history and run stats, and the duplicate `status-run-access.ts` is removed.
