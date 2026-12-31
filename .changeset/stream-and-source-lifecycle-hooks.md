---
"@checkstack/logstream-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-backend": minor
"@checkstack/telemetry-backend": minor
"@checkstack/telemetry-backend-api": patch
---

Log, metric and trace streams and telemetry sources announce their lifecycle through the generic `core.resource.created`, `core.resource.updated` and `core.resource.deleted` hooks.

- Every stream write path emits after it commits: `createStream`, `updateStream` (with the changed body fields as `changedFields`), `deleteStream` (only when a stream was actually removed), stream system links (`changedFields: ["systemLinks"]`, only when the set changed), logstream pattern writes (`changedFields: ["patterns"]`), the environment cleanup after a catalog environment is deleted (`["environmentId"]`) and the link cleanup after a catalog system is deleted (`["systemLinks"]`).
- Every telemetry source write path emits through one function: create, update, delete, webhook-secret and push-token rotation, and the stream-deletion cascade (`deleted` for purged sources, `updated` with `["bindings"]` for the rest). Run bookkeeping (`lastRunAt`, failure counters) does not emit.
- `logstream.patterns.changed` and `telemetry.source.reconcile-requested` are declared `internal: true` (plumbing inside one plugin); all four hooks of these packages now carry `version` and `description`.
