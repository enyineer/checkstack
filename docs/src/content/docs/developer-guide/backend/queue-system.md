---
title: "Queue system"
description: "Run scheduled jobs and background work once per cluster, with retries, and write a queue backend that passes the shared contract tests."
---

The queue runs work outside a request: a nightly cleanup, an export, a call to a slow system. A plugin declares a scheduled job or a worker, and the platform takes care of the queue, the consumer group, the schedule, the retries and the case of several instances. You only need the raw queue interface to write a queue backend, or for schedules that depend on your data.

## Scheduled jobs and workers

```ts
import { z } from "zod";
import {
  OUTWARD_STALE_AFTER_SECONDS,
  coreServices,
  createBackendPlugin,
  type JobSpec,
  type WorkerSpec,
} from "@checkstack/backend-api";

// jobs.ts: the persisted half, so a test can pin the names
export const sweepJob = {
  id: "sweep",
  // What it does, in plain words: people read it in the list of jobs.
  label: "Delete old reports",
  cron: "17 * * * *",
} satisfies JobSpec;
export const exportWorker = {
  id: "export",
  label: "Create a report",
  retries: 3,
  // Somebody waits for it: not worth much tomorrow.
  staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
} satisfies WorkerSpec;

// One schema is the job's shape, for the compiler and at run time.
export const ExportRequestSchema = z.object({ reportId: z.string() });

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { rpc: coreServices.rpc },
      init: async ({ rpc }) => {
        env.registerJob({
          ...sweepJob,
          run: async ({ logger }) => {
            const removed = await pruneOldRows();
            logger.debug(`Removed ${removed} rows`);
          },
        });

        const exports = env.registerWorker({
          ...exportWorker,
          payload: ExportRequestSchema,
          handler: async ({ data }) => {
            await buildExport({ reportId: data.reportId });
          },
        });

        rpc.registerRouter({
          contract: reportContract,
          router: createReportRouter({
            // Resolves when the job is stored, not when it ran.
            requestExport: ({ reportId }) =>
              exports.enqueue({ data: { reportId }, jobId: `export-${reportId}` }),
          }),
        });
      },
    });
  },
});
```

- A job runs **once per tick for the whole cluster**, and a worker handles each job on **one** instance.
- A `cron` pattern is read in **UTC**: `0 3 * * *` runs at 03:00 UTC wherever the server is.
- Jobs and workers start after every plugin has initialized. One that you register in `afterPluginsReady` starts right after it.
- `label` is required. Settings > Queue and cache shows it for every run, schedule and waiting job, so start with a verb and leave out the name of your plugin. It is not stored with the job: a job that an older release queued shows the new name too, and you can change it at any time.
- When the queue backend is not reachable at boot, the platform starts anyway and keeps trying until your jobs are scheduled.
- A schedule of your plugin that no job claims anymore is removed when the plugin starts. Uninstalling the plugin removes its schedules and waiting jobs.

### Options of `enqueue`

| Option | Meaning |
| --- | --- |
| `startDelay` | Seconds before the job may run. |
| `priority` | An integer from 0 (the default) to 1000. Among the jobs that are ready, higher runs first; equal ones run in order. |
| `jobId` | Deduplicates. Any non-empty string. |

```ts
await exports.enqueue({ data: { reportId: "r1" }, startDelay: 5 }); // seconds
```

`jobId` merges enqueues of the same work:

- While a job with the id is delayed, waiting or waiting for a retry, another enqueue is ignored: the job has yet to run.
- While it is running, another enqueue makes it run **once more** afterwards, because the handler may already have read the old state. However many arrive, one follow-up runs.
- Once it finished, or failed for good, the id is free.

So put ids into `data` and read the current state in the handler. A `jobId` does not make a handler run only once ever.

### Payload schemas

A job is stored as JSON, handled on any instance, and possibly by a newer release than the one that enqueued it. Every worker declares a `payload` schema, and the platform parses each job with it before the handler runs:

- The handler gets the parsed value: unknown keys stripped, defaults applied.
- A job that does not match is logged and moved to **failed without retries**, because it can never succeed.
- A `Date` arrives as a string and `undefined` is gone, on every backend. Use `z.coerce.date()` for a date.

Keep the schema accepting what an older release may have queued. Add fields as optional or with a default, never as required:

```ts
export const ExportRequestSchema = z.object({
  reportId: z.string(),
  // Added later: jobs queued before the field existed read as "csv".
  format: z.enum(["csv", "pdf"]).default("csv"),
});
```

### Retries, and why handlers must be idempotent

A worker's failing handler runs again after 2, 4, 8, ... seconds, `retries` times (3 when you leave it out). A scheduled job has 0 retries by default: the next tick is its retry.

Delivery is **at least once**. A handler can see a job twice: it failed after half of its work and is retried, or its instance died while it ran. Write handlers so that a second run changes nothing:

- Read the current state first, and stop when the work is done.
- Use upserts and unique keys instead of plain inserts.
- Pass an idempotency key to a system you call. `job.id` is the same for every attempt.
- Set `retries: 0` when a duplicate is worse than a miss, like placing a phone call.

To give up at once, throw an `UnrecoverableJobError` from `@checkstack/queue-api`:

```ts
handler: async ({ data, job }) => {
  const report = await store.find(data.reportId);
  if (!report) throw new UnrecoverableJobError({ message: "The report is gone." });
  if (report.exportedAt) return; // an earlier attempt finished it
  await upload({ report, idempotencyKey: job.id });
  await store.markExported(report.id);
},
```

### Old jobs

When no instance ran for days, everything that waited is delivered in the first minute after the start. Cleaning up late is right. Telling somebody about last Tuesday is not. So every worker says how old a job may be, in `staleAfterSeconds`, counted from when the job was due:

| The work ... | `staleAfterSeconds` |
| --- | --- |
| tells somebody or starts something: a message, a page, a webhook, an automation | `OUTWARD_STALE_AFTER_SECONDS` (one hour) |
| cleans up or brings data in line | `"never"` |
| reads the present, many times over: a poll, a check | a day or so, to skip the pile |

An older job is not run. It is counted on the queue page, so an administrator can see why a message never came.

Sometimes only the handler can tell. Use `"never"`, compare `job.dueAt`, bring your own state in order and return `"stale"`, so it is counted too:

```ts
import { isStale } from "@checkstack/backend-api";

handler: async ({ data, job }) => {
  if (isStale({ since: job.dueAt, staleAfterSeconds: 15 * 60 })) {
    await calls.markNotPlaced({ callId: data.callId });
    return "stale";
  }
  await calls.place({ callId: data.callId });
},
```

> [!IMPORTANT]
> The age of a job says nothing about whether it is still true. Before you skip something that reports a problem, check whether the problem is still there: nobody may miss an outage that is going on because the platform was down when it began.

A scheduled job runs late by default, because most look at the present. Set `staleAfterSeconds` on one that speaks about its time, like a weekly report. A sweep that finds overdue rows in your own table needs the same care: the rows do not know that the platform was down.

### Persisted names

Queue names, consumer groups and schedule keys live in the queue backend, so they are derived once and never change on their own:

| Value | Default |
| --- | --- |
| Queue | `<pluginId>-<id>` |
| Consumer group | `<queue>-worker` |
| Schedule key | the queue name |

Renaming the `id` of a released job strands what waits under the old name. Keep the strings with `names: { queue, group, jobId }` instead, and pin them in a test with `resolveJobNames`.

### One schedule per record

For schedules that follow your data (one per monitored source, say) use the worker's queue. `reconcileRecurringJobs` from `@checkstack/queue-api` creates, updates and removes schedules until they match a list, and is safe to run on every instance:

```ts
const pulls = env.registerWorker({ ...pullWorker, payload: PullSchema, handler });

await reconcileRecurringJobs({
  queue: pulls.queue,
  desired: sources.map((source) => ({
    jobId: `pull:${source.id}`,
    intervalSeconds: source.intervalSeconds,
    data: { sourceId: source.id },
  })),
  ownsJobId: (jobId) => jobId.startsWith("pull:"),
});
```

Name the schedules, or Settings > Queue and cache shows one identical line per source. `nameSchedules` on the worker answers with what each schedule works on, and the list shows "Fetch metrics: Checkout API". It is called for the schedules on screen, so read the names in one query:

```ts
const pulls = env.registerWorker({
  ...pullWorker,
  payload: PullSchema,
  nameSchedules: async () =>
    new Map((await listSources()).map(({ id, name }) => [`pull:${id}`, name])),
  handler,
});
```

Scheduling an id again with the same interval, or the same cron pattern and time zone, updates its data and keeps the time of the next run. A schedule with a `cronPattern` is read in UTC unless you pass a `timezone` (an IANA name such as `Europe/Berlin`). Never cancel a schedule when your instance shuts down: it belongs to the cluster.

## Guarantees

Both shipped backends, in memory and BullMQ, give the same guarantees, and the same test suite checks them.

- **Consumer groups.** Every group receives a copy of every job. Within a group a job goes to one consumer, on whichever instance.
- **New groups.** A group receives the jobs enqueued after it registered, and delayed jobs that become due after it. Jobs enqueued while a queue has no group at all are held for the first one.
- **A group nobody consumes.** Its jobs wait, across restarts, for up to a week. Then the group and its jobs are dropped.
- **All or nothing.** When `enqueue` resolves, the job reaches every group; when it rejects, none.
- **Schedules.** Each tick reaches every group once, however many instances scheduled it.
- **Shutdown.** Running handlers finish; a job whose instance is killed runs again on another one.

What differs:

| | In memory (`memory`) | BullMQ (`bullmq`) |
| --- | --- | --- |
| Instances | One only | Any number |
| Restart | Waiting jobs are lost, schedules are created again | Everything is kept |
| Size | `enqueue` fails at `maxQueueSize` (10,000 by default) | Bounded by Redis |
| Finished jobs shown | The last 200 per state | Completed for 1 hour (1,000 per group), failed for 7 days (5,000 per group) |

BullMQ needs **three Redis connections per instance**, however many plugins and queues it has.

Use the in-memory queue for development and small single-instance installs.

### Changing the backend

An administrator changes the backend under **Settings > Platform > Queue and cache**. Running jobs finish, then schedules, waiting, delayed and retried jobs move to the new backend, on every instance. Consumers keep working: `queueManager.getQueue(name)` returns a stable object.

## The raw queue

`coreServices.queueManager` hands out queues by name, for platform code and queue backends. In a plugin use `registerWorker`, or a [hook](/checkstack/developer-guide/backend/hooks/) for an event other plugins listen to. If you do use it, prefix the name with your plugin id: queue names are shared by all plugins.

```ts
const queue = queueManager.getQueue<{ id: string }>("my-plugin-refresh");

const subscription = await queue.consume({
  consumer: async (job) => {
    const { id } = z.object({ id: z.string() }).parse(job.data);
    await refresh({ id });
  },
  options: { consumerGroup: "my-plugin.refresh", maxRetries: 3 },
});
await queue.enqueue({ data: { id: "1" } });

// Stop this consumer. Its group keeps its jobs for the other instances.
await subscription.close();
```

A group of one instance (`groupLifetime: "instance"`, with a name unique to the process) is a broadcast: every instance gets each job. It ends with the process, and expires after five minutes when the process dies.

> [!WARNING]
> Do not use a broadcast to keep a cache of each instance up to date. Use the [shared cache](/checkstack/developer-guide/backend/cache-system/), which has one copy to invalidate.

## Write a queue backend

Start from the scaffold: `bun run create` (or `bunx create-checkstack-plugin`) has a **Queue backend** family with a complete in-memory queue and the contract tests, so you can replace the storage step by step.

A backend is a `QueuePlugin`: metadata, a versioned config, declared capabilities and a factory for `Queue` objects.

```ts
import { field, secret, Versioned } from "@checkstack/common";
import type { CreateQueueArgs, Queue, QueuePlugin } from "@checkstack/queue-api";
import { z } from "zod";

const configSchema = z.object({
  servers: field.text({ destination: true }).min(1).max(1000).describe("NATS server addresses"),
  password: secret().max(4096).optional().describe("Password"),
  concurrency: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .describe("Jobs one consumer group runs at a time on an instance"),
});
type NatsConfig = z.infer<typeof configSchema>;

export class NatsQueuePlugin implements QueuePlugin<NatsConfig> {
  id = "acme-nats"; // persisted when an administrator selects it: never rename
  label = "NATS";
  description = "Queue on a NATS server";
  capabilities = {
    distributed: true,
    persistent: true,
    recurring: true,
    delay: true,
    priority: true,
  };
  config = new Versioned({ version: 1, schema: configSchema });

  constructor(private readonly options: { namespace: string }) {}

  // Saving a config that points at the same storage must not move the jobs.
  storageKey({ config }: { config: NatsConfig }) {
    return `${config.servers}/${this.options.namespace}`;
  }

  createQueue<T>({ name, config, logger }: CreateQueueArgs<NatsConfig>): Queue<T> {
    return new NatsQueue<T>({ name, config, logger, ...this.options });
  }
}
```

A secret needs `secret()`: a plain string is stored unencrypted. Mark each field that says where the backend connects with `destination: true` (`field.text`) or `"x-destination": true` (`configString`, `configNumber`): the platform then asks for the secret again when that field changes, instead of sending the stored one to another server. Every string and number needs bounds and a description, or the platform refuses the backend.

Register it from an `init` that declares the contribution, so it exists before the first plugin asks for a queue, and fold the [instance namespace](/checkstack/developer-guide/architecture/parallel-instances/) into every name on the server:

```ts
register(env) {
  env.registerInit({
    contributes: [queueBackendExtensionPoint],
    deps: { instanceRuntime: coreServices.instanceRuntime },
    init: async ({ instanceRuntime }) => {
      env
        .getExtensionPoint(queueBackendExtensionPoint)
        .register(new NatsQueuePlugin({ namespace: instanceRuntime.namespace }));
    },
  });
},
```

### The contract

`Queue` in `@checkstack/queue-api` documents each member. These are the parts that are easy to get wrong:

- **Groups are yours to build.** Most brokers give a message to one worker. Store the groups on the server, because the instance that enqueues is not the one that consumes.
- **`"instance"` groups need a lease.** A process that is killed cleans nothing up.
- **Retries belong to the group.** One group's retry must not reach the others. `retryDelaySeconds` gives the waits.
- **Repeating `scheduleRecurring` is normal.** Every instance does it at every boot. It must not add a run, move the next one, or drop one that is due.
- **Report a failed connection, do not throw it.** `testConnection` resolves to `{ ok: false, message, details }` when the server cannot be used, and leaves nothing behind there.
- **`storageId`** (optional) names the data the queue works on. Implement it when the storage can lose its data while the platform keeps running: the platform compares it once a minute and creates the recurring schedules again when it changed. Leave it out when the data ends with the process.
- **`movePending` and `importPending`** carry the waiting jobs when an administrator changes the backend. Several instances call `movePending` at once.
- **Schedules are not optional.** The scheduled jobs of every plugin use them. `nextCronRun` gives the next time of a cron pattern when your broker has no schedules.
- **Keep `dueAt`.** A retry, a restart and a move to another backend do not make a job younger.
- **Share connections.** The platform opens over a hundred queues with a few hundred consumers. A connection for each exhausts a small managed server. The BullMQ backend waits for all of them on one, see `marker-reader.ts`.
- **Your server can be down.** `consume` must succeed and start later. `enqueue` must fail within seconds, and work again when the server is back.

The platform checks the options of every call (`assertEnqueueOptions` and its siblings), so a backend can rely on their ranges.

### Test it with the contract suite

`describeQueueContract` from `@checkstack/test-utils-backend` turns the guarantees above into tests. The shipped backends run the same suite, the BullMQ one with two "pods" against a real Redis:

```ts
import { describeQueueContract } from "@checkstack/test-utils-backend";
import { NatsQueuePlugin } from "./plugin";

describeQueueContract({
  name: "NATS",
  // Needs a server: run it where you have one.
  skip: !process.env.NATS_URL,
  createPod: ({ storage, concurrency }) => ({
    plugin: new NatsQueuePlugin({ namespace: storage }),
    config: { servers: process.env.NATS_URL!, concurrency },
  }),
  cleanup: ({ storage }) => deleteStreams({ namespace: storage }),
});
```

Each call of `createPod` is one process of a cluster: return a new plugin object with its own connections. Pods with the same `storage` share their jobs, others share nothing. A backend that can shorten its delays passes `delayScale` to make the suite faster. `plugins/queue-bullmq-backend` is a complete example, including tests for killed processes and a lost connection.

## Statistics

`getStats` counts per consumer group: a job that waits for two groups counts as two.

| Field | Meaning |
| --- | --- |
| `pending` | Could run now but has not started. These are the waiting jobs the platform alerts on. |
| `delayed` | Not due yet: a start delay, the wait before a retry, the next run of a schedule. |
| `processing` | Running. |
| `completed`, `failed` | Finished ones the backend still remembers. |
| `consumerGroups` | Registered groups. |
| `scope` | `"cluster"` when the numbers cover all instances, `"instance"` when they are this process's own. |

`listJobs` returns one row per job and group, without the payload, because a payload can hold secrets. The administrator sees both under **Settings > Platform > Queue and cache**.
