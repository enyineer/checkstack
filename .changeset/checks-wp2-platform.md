---
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-execution": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/common": minor
---

Platform support for multi-step collectors.

- `CollectorStrategy.compileAssertions({ config, result })`: rules a collector derives from its own config are graded by the stock evaluator ahead of the entry's stored rules, on every path (scheduled run, satellite ingest, Test now).
- `CollectorStrategy.limitToStep` and the optional `upToStep: { collectorEntryId, stepId }` input of `testNow` run a multi-step collector only up to a step ("Run up to this step").
- `execute` receives `registerSecretValue`: a value a collector learns during the run (an extracted token) joins the run's secrets and is masked from stored results, captures and messages.
- New result-field meta `x-uncaptured` keeps an ephemeral field out of the run capture; a guard test requires it to be `x-ephemeral` too.
- `isSensitiveHeaderName` and `MASKED_HEADER_VALUE` moved to `@checkstack/healthcheck-common` so plugins mask traces by the same rule as run captures (still re-exported by `healthcheck-backend`).
