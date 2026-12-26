---
"@checkstack/backend-api": minor
"@checkstack/test-utils-backend": minor
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/dependency-common": minor
"@checkstack/dependency-backend": patch
---

The built-in trigger consumer, the health-check executor, the rollup consumer and the telemetry pull worker and reconcile job are registered through `env.registerWorker` / `env.registerJob` with their historic queue and group names pinned. `backend-api` exports `WorkerRegistrar`; `test-utils-backend` adds `createWorkerRegistrar`, `stubRpcClient` and call capture on `createMockRpcClient`. Dependency mutations declare `meta.emits`.
