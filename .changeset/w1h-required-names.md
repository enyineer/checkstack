---
"@checkstack/common": major
"@checkstack/backend-api": major
"@checkstack/queue-api": major
"@checkstack/backend": minor
"@checkstack/queue-common": major
"@checkstack/queue-backend": minor
"@checkstack/queue-frontend": minor
"@checkstack/queue-memory-backend": minor
"@checkstack/queue-bullmq-backend": minor
---

Jobs and kinds of things have readable names. Every background job and worker brings a `label`, and the job table shows it: "Delete unused files" instead of a queue name. The table has a new first tab "Scheduled" with the next run of every repeating job. Jobs that were queued before this version get their name by looking up the job, so nothing has to be done after an upgrade.

BREAKING CHANGES:
- `label` is required in `env.registerJob` and `env.registerWorker` (`JobSpec` and `WorkerSpec` in `@checkstack/backend-api`). Write what the job does: "Delete unused files".
- `labelPlural` is required in `defineResource` and `defineAccessRule` (`@checkstack/common`). There is no guess from the singular any more.
- `QueueManager` in `@checkstack/queue-api` has a new method `labelJobs`, `listJobs` and `listSkippedJobs` return a `label` for each job, and `JobState` has the new value `scheduled`. A queue plugin returns the next runs of its schedules for it, and leaves them out of `pending`.
- `JobSummaryDto` and the skipped jobs in `@checkstack/queue-common` have a required `label`.
