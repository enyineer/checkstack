---
"@checkstack/common": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/healthcheck-script-backend": patch
"@checkstack/satellite": patch
"@checkstack/ui": patch
---

Test now no longer says "Passed" for a script check that returned `success: false`, threw or did not compile. A check item that could not complete now fails the test with its own message, exactly like a real run.

- New shared `gradeCheckItem` / `collectorErrorOf` / `COLLECTOR_ERROR_KEY` in `@checkstack/healthcheck-common`: the run executor, satellite ingest and the editor's live re-grade all grade a check item through it.
- `ResultEnvelope` gains an optional `itemErrors` list (items that could not complete, with their why); the health-check run envelope fills it.
- The test panel says "Check completed" instead of "Request completed" for every check type, and the rule verdict chip no longer puts a space before its comma ("Passes, got 200").
- The inline script starter no longer greets an empty system name in a test without a system.
