---
"@checkstack/backend-api": major
"@checkstack/queue-api": major
"@checkstack/queue-bullmq-backend": patch
"@checkstack/queue-memory-backend": patch
"@checkstack/backend": patch
"@checkstack/test-utils-backend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/automation-backend": patch
---

Queue workers parse every job with a required `payload` zod schema before the handler runs, and event-bus hooks parse every delivery with the hook's `payload` schema before a listener runs. A job is enqueued on one pod and handled on another (possibly a newer release), so its data is now validated instead of trusted.

A job or hook delivery that does not match its schema is logged with the worker id, queue and job id and moved straight to failed without retries (`UnrecoverableJobError`, honoured by the BullMQ and in-memory queue backends), so a malformed job no longer crashes the handler or causes a retry storm. Every worker in the repo declares its payload schema; schemas accept the shapes older releases enqueued (the health-check job's `environmentId` defaults to `null` for jobs queued before it existed).

BREAKING CHANGES:
- `env.registerWorker` requires a `payload` zod schema; the handler and `enqueue` types are inferred from it. Declare `payload: z.object({...})` instead of `registerWorker<T>(...)`.
- `@checkstack/queue-api` exports `UnrecoverableJobError` / `isUnrecoverableJobError`; a custom queue backend must move such a failure to failed without retrying.
