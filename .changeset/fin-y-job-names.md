---
"@checkstack/backend-api": minor
"@checkstack/queue-api": minor
"@checkstack/backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/automation-backend": patch
---

Jobs that share a worker can be told apart. The list of jobs shows what each schedule works on: "Sync from Git: acme/platform", "Run a health check: API uptime on Checkout (Production)", the automation a schedule starts, and the telemetry source it reads.

A worker with one schedule per record names them with the new optional `nameSchedules` of `env.registerWorker`.
