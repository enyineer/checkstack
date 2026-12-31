---
"@checkstack/backend-api": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/logstream-backend": patch
---

A health-check run recorded before the run-explanation feature now reads by its real log pattern, not "Pattern occurrence #1".

A pattern-occurrence or pattern-metric result that predates the `pattern` evidence field is named from the check's CURRENT config: `CollectorStrategy.describeInstance` falls back to a config-resolved text (`instanceText`), and the platform resolves it in ONE batched lookup per collector (`CollectorStrategy.resolveInstanceText`) for the whole run page, so an old run is never an N+1. A configured instance that was since removed keeps its numbered name.
