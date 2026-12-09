---
"@checkstack/telemetry-backend": minor
"@checkstack/catalog-backend": minor
"@checkstack/logstream-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-backend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/tracestream-frontend": minor
---

Stream environments are validated and cleaned up, and the stream management lists show them.

- `createStream` / `updateStream` on log, metric and trace streams reject an `environmentId` the catalog does not know (BAD_REQUEST with a clear message). BREAKING: a client that sent an arbitrary string as `environmentId` now gets an error. The check is `createEnvironmentValidator` (new in `@checkstack/telemetry-backend`) over the catalog `getEnvironment` read.
- Catalog emits a new `catalogHooks.environmentDeleted` hook (`catalog.environment.removed`) when an environment is deleted, from the admin API and from GitOps. The three stream backends subscribe (work-queue) and set `environment_id` to null on affected streams. The stream backends now depend on `@checkstack/catalog-backend` for the hook.
- The log, metric and trace stream lists under Settings gain an **Environment** column and an Environment filter (`useStreamEnvironmentColumn` from `@checkstack/catalog-frontend`). The filter starts on all environments and does not follow the top-bar environment.
