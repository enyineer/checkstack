---
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-execution": minor
"@checkstack/healthcheck-http-backend": minor
"@checkstack/healthcheck-http-common": minor
"@checkstack/backend-api": minor
"@checkstack/satellite": minor
---

A failed run says what failed, where and why in plain words, also when an older release stored it. A run that could not connect names the address and the cause ("Could not connect to orders-db:5432: connection refused"), and a multi-step request names the step and the field ("Check out: status code 500, expected 200") instead of `steps.check_out.statusCode`.

New: a collector can put result fields that depend on its settings in words (`describeResult`), and a strategy can say where it connects to (`describeTarget`, answered by `HealthCheckStrategyBase` for the usual field names). `getDetailedHistory` takes `latestFailureOf`: the newest run that did not pass of each listed check, in one read.
