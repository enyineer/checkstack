---
"@checkstack/queue-api": major
"@checkstack/queue-bullmq-backend": major
"@checkstack/queue-memory-backend": major
"@checkstack/backend-api": major
"@checkstack/backend": minor
"@checkstack/test-utils-backend": major
"@checkstack/queue-common": minor
"@checkstack/queue-backend": minor
"@checkstack/queue-frontend": minor
"@checkstack/scripts": minor
---

Make the job queue behave as documented on every backend.

What happens on upgrade, automatically: every pod uses the selected queue backend from the start (until now all queues created during boot ran in memory after a restart, whatever was selected). Waiting, prioritized and delayed jobs and recurring schedules that an earlier release left in Redis are taken over and delivered once, also while old and new pods run side by side. Failed jobs stay listed for seven days. Completed jobs that earlier releases never removed are deleted in the background, and a queue that no pod opened for 30 days is deleted. Changing the queue backend or its configuration now moves waiting, delayed and retried jobs and all schedules; what could not be moved is shown after saving.

BullMQ backend:

- Every consumer group receives every job. A broadcast reaches every pod, and two plugins that listen to the same event no longer take events from each other.
- Failing jobs are retried with the consumer's `maxRetries`, after 2, 4, 8, ... seconds.
- A higher priority runs first.
- Any string is a job id, also one with `:`. An id is free again when its job finished.
- Finished jobs are removed (completed after an hour, failed after seven days). The group of a pod that died disappears after five minutes; a worker group nobody consumes is kept for a week.
- The platform reconnects after a Redis outage, starts while Redis is still down, and can shut down during an outage.
- Counts and the job list cover all consumer groups. Delayed jobs are counted on their own and no longer raise the queue lag.

The queue backend scaffold is a complete in-memory queue now, with schedules, and runs the contract tests. `nextCronRun` in `@checkstack/queue-api` helps a backend whose broker has no schedules.

Nothing below concerns people who only run Checkstack; it is for plugin authors.

BREAKING CHANGES:

- `onHook` and `eventBus.subscribe` require `options.mode`. `broadcast` is no longer the default and takes no `maxRetries`: use `work-queue` with a `workerGroup` for everything that writes or calls out, and `broadcast` for state of the process.
- A failed subscription, such as a duplicate `workerGroup`, keeps the plugin from starting instead of being logged. Give every subscription of a plugin its own group.
- Work-queue listeners and workers are retried on BullMQ too. Make them idempotent: `meta.eventId` (new) and `job.id` stay the same for every delivery.
- `Queue.consume` resolves to a `QueueSubscription`; call its `close()` to stop one consumer.
- `priority` is an integer from 0 to 1000, higher first. Other values are refused.
- An enqueue with a `jobId` that is running now runs once more afterwards. Enqueue ids and read the current state in the handler.
- Job data is JSON on the in-memory backend too. Use `z.coerce.date()` in a payload schema that takes a date.
- Scheduling a recurring job again with the same interval keeps its next run and no longer runs at once. Enqueue a job when you want a run now.
- `QueueManager.getInFlightJobCount` is removed; read `processing` of `getAggregatedStats`.
- A queue backend implements `movePending` and `importPending`, reports `delayed` in `QueueStats`, and passes `describeQueueContract` from `@checkstack/test-utils-backend`.
