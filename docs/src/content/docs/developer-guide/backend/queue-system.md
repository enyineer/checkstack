---
title: "Queue System"
description: "Reliable job execution with retries, consumer groups, priorities, delayed jobs, and pluggable backends."
---
## Overview and Concepts

### What is the Queue System?

The Queue system is Checkstack's abstraction for asynchronous task processing. It provides:

- **Reliable job execution** with automatic retries and exponential backoff
- **Flexible message routing** via consumer groups (work queue or broadcast patterns)
- **Priority-based processing** to handle urgent tasks first
- **Delayed job execution** for scheduled or periodic tasks
- **Pluggable backends** allowing you to swap between in-memory, Redis, or custom implementations

### Core Concepts

#### Jobs

A **job** represents a unit of work to be processed asynchronously. Each job contains:

```typescript
interface QueueJob<T = unknown> {
  id: string;              // Unique identifier
  data: T;                 // The payload to process
  priority?: number;       // Higher values = processed first (default: 0)
  timestamp: Date;         // When the job was enqueued
  attempts?: number;       // Current retry count
}
```

#### Queues

A **queue** is a named channel for jobs of a specific type. Queues handle:

- **Enqueuing** jobs with optional priority, delay, or deduplication
- **Consuming** jobs via registered handlers
- **Routing** jobs to consumer groups
- **Statistics** for monitoring pending, processing, completed, and failed jobs

#### Consumer Groups

**Consumer groups** determine how messages are distributed across multiple instances:

- **Work Queue Pattern** (Competing Consumers): Multiple consumers share the same `consumerGroup` ID. Each message is delivered to only one consumer in the group (load balancing).
- **Broadcast Pattern** (Fan-out): Each consumer uses a unique `consumerGroup` ID (e.g., suffixed with instance ID). Every consumer receives a copy of every message.

#### Priorities

Jobs can be assigned a numeric priority (higher = more urgent). The queue processes higher-priority jobs before lower-priority ones, regardless of enqueue order.

### When to Use the Queue System

Use the Queue system when you need:

- **Asynchronous processing** that shouldn't block HTTP responses
- **Distributed coordination** for tasks that should run on only one instance
- **Broadcast notifications** that every instance must handle
- **Periodic or scheduled tasks** with resilience to restarts
- **Retry logic** for unreliable operations (API calls, network requests)

---

## Architecture

The Queue system is built on a **factory pattern** that allows different backends to be used transparently.

### Core Components

#### QueuePlugin

The `QueuePlugin` interface defines how to create queue instances:

```typescript
interface QueuePlugin<Config = unknown> extends RegistryDefinition<Config, QueueCapabilities> {
  id: string;                      // Persisted active-backend id (e.g., "memory", "bullmq"); never rename
  label: Text;                     // Human-readable name (sentence case)
  description?: Text;              // Optional description
  icon?: IconName;                 // Optional icon

  config: Versioned<Config>;       // Schema, version and migrations

  /** Required: what the backend is. The platform decides from these, never from `id`. */
  capabilities: QueueCapabilities;
  /** `true` on the backend a fresh install starts on (at most one backend). */
  isDefault?: boolean;

  createQueue<T>(args: { name: string; config: Config; logger: Logger }): Queue<T>;
}

type QueueCapabilities = {
  distributed: boolean; // jobs shared by every replica; false = one instance only
  persistent: boolean;  // pending jobs survive a restart
  recurring: boolean;   // scheduleRecurring is honoured
  delay: boolean;       // startDelay is honoured
  priority: boolean;    // priority orders jobs
};
```

All queue plugins must implement this interface to be compatible with the system.

The platform never recognises a backend by its id. The settings page shows the "single-instance queue" warning for any backend whose `capabilities.distributed` is `false`, and a fresh install starts on the backend that declares `isDefault` (the in-memory one). A stored active backend id such as `"memory"` is persisted data and keeps resolving through the registry. At most one registered backend may declare `isDefault`, and its config schema must parse `{}` (every field has a default); a violation throws at registration, naming both plugins.

#### Queue backend extension point

Queue plugins register on `queueBackendExtensionPoint` (id `queue.backend`) from `@checkstack/backend-api`:

```typescript
interface QueueBackendExtensionPoint {
  register(plugin: QueuePlugin<unknown>): void;
}
```

Register from `init`, and declare `contributes: [queueBackendExtensionPoint]` on `registerInit` so the queue manager initializes after every backend has registered. The host enforces this: calling `env.getExtensionPoint(queueBackendExtensionPoint)` from a plugin that did not declare `contributes` fails the plugin's boot with a message naming the missing declaration, and the repo guard `scripts/extension-point-ordering.test.ts` catches the same mistake statically.

#### QueueManager

The `QueueManager` service is responsible for managing queue instances and backend switching:

```typescript
interface QueueManager {
  // Get or create a queue proxy (synchronous, returns stable reference)
  getQueue<T>(name: string): Queue<T>;
  
  // Active backend management
  getActivePlugin(): string;
  getActiveState(): QueueActiveState; // "active", or "unavailable" with the reason
  setActiveBackend(args: { pluginId: string; config: unknown }): Promise<SwitchResult>;
  testBackend(args: { pluginId: string; config: unknown }): Promise<ConnectionTestResult>;
  
  // Multi-instance coordination  
  startPolling(intervalMs?: number): void;
  
  // Monitoring and status
  getInFlightJobCount(): Promise<number>;
  listAllRecurringJobs(): Promise<RecurringJobDetails[]>;
  
  // Graceful shutdown
  shutdown(): Promise<void>;
}
```

Applications use `QueueManager.getQueue()` to obtain queue references without knowing which backend is active. The returned queue is actually a `QueueProxy` that provides stable references across backend switches.

**Uninstalling the active backend's plugin.** The manager listens to the owned `queue.backend` registry. When the plugin that contributed the ACTIVE backend is uninstalled, the manager stops the queues it built, drops them and reports `getActiveState()` as `unavailable` with the reason; it logs an error and every `enqueue` on a proxy fails with that reason instead of reaching a dead backend. It does not silently fall back to another backend (jobs would be lost without a trace). Stored consumers are kept, and when the plugin is installed again the manager rebuilds the queues from the stored config and re-applies them. `queue.getConfiguration` returns `status: "unavailable"` with the reason, which the settings page shows as an error.

#### QueueProxy

The `QueueProxy` class wraps actual queue implementations to provide:

- **Stable references**: The same proxy can survive backend switches
- **Subscription replay**: When switching backends, all subscriptions are automatically re-applied
- **Pending operation tracking**: Waits for in-flight operations before switching

```typescript
class QueueProxy<T> implements Queue<T> {
  // All Queue methods delegate to the underlying implementation
  // On backend switch, subscriptions are automatically replayed
  async switchDelegate(newQueue: Queue<T>): Promise<void>;
}
```

#### Queue Interface

The `Queue` interface is the primary interaction point:

```typescript
interface Queue<T = unknown> {
  enqueue(args: {
    data: T;
    options?: {
      priority?: number;
      startDelay?: number;  // Delay before job becomes available
      jobId?: string;       // For deduplication
    };
  }): Promise<string>;

  consume(args: {
    consumer: QueueConsumer<T>;
    options: ConsumeOptions;
  }): Promise<void>;

  // Recurring job management (native support): an interval OR a cron pattern
  scheduleRecurring(args: {
    data: T;
    options: {
      jobId: string;
      startDelay?: number;
      priority?: number;
    } & ({ intervalSeconds: number } | { cronPattern: string });
  }): Promise<string>;
  cancelRecurring(args: { jobId: string }): Promise<void>;
  listRecurringJobs(): Promise<string[]>;
  getRecurringJobDetails(args: { jobId: string }): Promise<RecurringJobDetails | undefined>;
  
  // Monitoring
  getInFlightCount(): Promise<number>;
  stop(): Promise<void>;
  getStats(): Promise<QueueStats>;
  // ok: false = the check completed and the backend is not usable
  testConnection(): Promise<ConnectionTestOutcome>;
}
```

---

## How It Works Internally

### Job Lifecycle

1. **Enqueue**: A job is added to the queue with optional priority, delay, or custom ID
2. **Routing**: The queue determines which consumer groups should receive the job
3. **Selection**: Within each consumer group, a consumer is selected (round-robin)
4. **Processing**: The consumer's handler function is invoked with the job
5. **Completion**: On success, the job is marked complete; on failure, it may be retried
6. **Cleanup**: Once all consumer groups have processed the job, it's removed from the queue

### Consumer Group Routing Logic

The queue maintains state for each consumer group:

```typescript
interface ConsumerGroupState<T> {
  consumers: Array<{
    id: string;
    handler: QueueConsumer<T>;
    maxRetries: number;
  }>;
  nextConsumerIndex: number;      // For round-robin selection
  processedJobIds: Set<string>;   // Track which jobs this group has seen
}
```

**Routing Rules:**

- A job is eligible for a consumer group if that group has NOT processed it yet
- Within a group, consumers are selected in round-robin order
- A job is removed from the queue only when ALL registered groups have processed it
- Failed jobs are re-added to the queue for retry (with exponential backoff)

### Priority Handling

Jobs are stored in priority order (higher priority first). When multiple jobs are pending:

1. The queue scans for the highest-priority job that hasn't been processed by a given consumer group
2. Jobs with the same priority are processed in FIFO order
3. Enqueuing a job triggers re-insertion at the correct position based on priority

### Delayed Job Execution

Jobs can be enqueued with a `startDelay` option (in seconds):

```typescript
await queue.enqueue({ data, options: { startDelay: 60 } }); // Available in 60 seconds
```

**Implementation:**

- Each job has an `availableAt` timestamp (current time + delay)
- The queue skips jobs where `availableAt > now` during selection
- Efficient implementations use timers to trigger processing when jobs become available

### Retry Mechanism with Exponential Backoff

When a consumer throws an error:

1. The job's `attempts` counter is incremented
2. If `attempts < maxRetries`, the job is re-queued
3. A delay is calculated: `2^attempts * 1000ms` (exponential backoff)
4. After the delay, the job becomes available for the same consumer group again
5. If `attempts >= maxRetries`, the job is marked as failed

**Example backoff sequence:**
- Attempt 1 fails → retry after 2 seconds
- Attempt 2 fails → retry after 4 seconds
- Attempt 3 fails → retry after 8 seconds
- Attempt 4 fails → mark as failed

### Job Deduplication via jobId

When enqueuing with a custom `jobId`:

```typescript
await queue.enqueue({ data, options: { jobId: 'healthcheck:system-123' } });
```

**Behavior:**

- If a job with this ID already exists, the enqueue is **ignored** (returns existing ID)
- This prevents duplicate jobs from being created in distributed scenarios
- Useful for periodic tasks or idempotent operations

### Concurrency Control

Queue implementations typically use a **semaphore** to limit concurrent job processing:

```typescript
const semaphore = new Semaphore(config.concurrency); // e.g., 10

async function processJob(job) {
  await semaphore.acquire();
  try {
    await handler(job);
  } finally {
    semaphore.release();
  }
}
```

This prevents resource exhaustion and allows fine-tuning of throughput.

---

## Behavior and Guarantees

### Delivery Semantics

The Queue system provides **at-least-once delivery**:

- Jobs are guaranteed to be delivered to each consumer group at least once
- In failure scenarios (e.g., crashes), jobs may be delivered more than once
- Consumer handlers should be **idempotent** to handle duplicate processing safely

### Message Ordering

- **Within a priority level**, jobs are processed in FIFO order
- **Across priority levels**, higher-priority jobs always come first
- **No strict ordering guarantee** for jobs processed by different consumer groups concurrently

### Consumer Group Isolation

- Each consumer group maintains independent processing state
- A failure in one consumer group does NOT affect other groups
- Groups can have different `maxRetries` settings

### Recurring Job Scheduling

When using `scheduleRecurring()`, jobs run on a **fixed wall-clock interval** (same as BullMQ):

```text
T=0:   Job A starts (intervalSeconds = 1)
T=1:   Job B starts (Job A still running)
T=2:   Job C starts (Job A still running, Job B running)
T=3:   Job A completes
```

**Key implications:**

- **Fixed timing**: Jobs start exactly at the configured interval, regardless of execution time
- **Potential overlap**: If jobs take longer than `intervalSeconds`, multiple jobs may run concurrently
- **Configuration updates**: Calling `scheduleRecurring()` with an existing `jobId` cancels the old interval and starts a new one with the updated configuration
- **`startDelay` phase offset**: `scheduleRecurring()` honors `startDelay` (seconds) by deferring the FIRST execution; the recurrence is then anchored to that first fire, so the phase offset persists for the schedule's whole life. Omitting it runs the first execution immediately (unchanged default).

> **Recommendation:** Set `intervalSeconds` to a value greater than the expected maximum execution time to avoid job accumulation. For health checks, consider the network timeout plus processing time.

> [!TIP]
> Use `startDelay` to **de-cluster** a large set of equal-interval jobs that would otherwise all fire on the same phase (a thundering herd). The health-check scheduler offsets each check's first fire by a small, deterministic fraction of its interval, so dozens of checks spread across the interval instead of hammering their targets at the same instant. Because the recurrence is anchored to the first fire, one jittered `startDelay` de-clusters every subsequent run too.

### Instance namespacing

When a backend runs as a SECONDARY instance sharing the same redis as the default instance (see [Parallel instances and namespacing](/checkstack/developer-guide/architecture/parallel-instances/)), a distributed queue backend MUST namespace its redis key space so the two instances cannot collide. The BullMQ backend does this by folding `coreServices.instanceRuntime.namespace` into its effective key prefix (`checkstack:` becomes `checkstack:preview:` under the `preview` namespace); the default instance's prefix is unchanged. All BullMQ keys - queues, jobs, schedulers, consumer groups - derive from the prefix, so this single fold isolates the entire key space. Custom distributed queue plugins should do the same.

### Graceful Shutdown

`queue.stop()` behavior:

1. Marks the queue as stopped (no new jobs are processed)
2. Waits for all currently processing jobs to complete
3. Returns once all in-flight work is finished

This ensures data consistency during application shutdown.

### Statistics and Monitoring

`queue.getStats()` returns:

```typescript
interface QueueStats {
  pending: number;       // Jobs waiting to be processed
  processing: number;    // Jobs currently being handled
  completed: number;     // Total successful jobs (lifetime)
  failed: number;        // Total failed jobs after all retries (lifetime)
  consumerGroups: number; // Number of active consumer groups
}
```

Use these metrics for monitoring, alerting, and capacity planning.

### Configuration Versioning and Migrations

Queue plugins support versioned configurations with automatic migrations:

- **config.version**: The current schema version
- **config.migrations**: The typed migration chain (`migrationChain<V1>().step(...)`) that upgrades old configs

When loading a config, the system:

1. Checks the stored version
2. Applies necessary migrations in sequence
3. Validates the final config against `config.schema`

This ensures backward compatibility when queue configuration evolves.

---

## Scheduled jobs and workers

Most plugins never touch `queueManager`. Declare a scheduled job or a queue worker on the plugin environment and the platform wires the queue, the consumer group, the recurring schedule and the error handling.

```ts
import { z } from "zod";
import type { JobSpec, WorkerSpec } from "@checkstack/backend-api";

// jobs.ts - a plain spec, so tests and the persisted-ids guard can read it
export const sweepJob = { id: "sweep", cron: "17 * * * *" } satisfies JobSpec;
export const exportWorker = { id: "export", retries: 3 } satisfies WorkerSpec;

// The payload schema is the single source of the job's shape.
export const ExportRequestSchema = z.object({ reportId: z.string() });
export type ExportRequest = z.infer<typeof ExportRequestSchema>;

// index.ts
register(env) {
  env.registerInit({
    deps: { logger: coreServices.logger },
    init: async ({ logger }) => {
      env.registerJob({
        ...sweepJob,
        run: async ({ logger }) => {
          await pruneOldRows();
        },
      });

      const exports = env.registerWorker({
        ...exportWorker,
        payload: ExportRequestSchema,
        handler: async (request) => {
          await buildExport(request);
        },
      });
      // Anywhere later (a router, a hook): enqueue typed work.
      await exports.enqueue({ data: { reportId: "r1" }, startDelay: 5_000 });
    },
  });
}
```

### Payload schemas

A job is enqueued on one pod and handled on whichever pod claims it, possibly
by a newer release after a deploy. So the data a handler receives is
**untrusted input**, not a value the compiler has seen. Every worker declares
a required `payload` zod schema; the handler's type and the typed `enqueue`
are both inferred from it, and the platform parses every job with it before
the handler runs:

- A valid job reaches the handler as the PARSED value (unknown keys stripped,
  defaults applied).
- A job that does not match is logged with the worker id, the queue and the
  job id, and moved straight to **failed without retries** (it can never
  succeed, so retrying would only repeat the error). Both queue backends
  honour this through `UnrecoverableJobError` from `@checkstack/queue-api`.

Keep the schema accepting every shape an older release may have enqueued and
that is still in the queue at deploy time. Add new fields as optional or with
a `.default(...)`, never as a new required field:

```ts
export const HealthCheckJobPayloadSchema = z.object({
  configId: z.string(),
  systemId: z.string(),
  // Added later: jobs queued before the field existed read as env-less.
  environmentId: z.string().nullable().default(null),
});
```

Event-bus hooks follow the same rule: a hook's `payload` schema parses every
delivery before a listener runs, and a mismatch fails the delivery without
retries.

### Naming and persisted ids

Queue names, consumer groups and recurring-job keys are persisted in the queue backend, so the defaults are derived from the plugin id and the job id and never change on their own:

| Value | Default |
|---|---|
| Queue | `<pluginId>-<id>` |
| Consumer group | `<queue>-worker` |
| Recurring job id | the queue name |

A job that predates this convention pins its historic strings with `names: { queue, group, jobId }` so an existing install keeps exactly one schedule per job. `scripts/persisted-ids.test.ts` holds a hand-written table of every job and fails when a derived string drifts.

### Behavior

- A job runs once per tick across all pods. Jobs of one plugin that share a queue and group share one consumer and are dispatched by their `id`.
- A failing `run` is caught and logged. With `retries` above 0 it is rethrown so the queue retries; the default for a job is 0 because the next tick is the retry. A worker uses the queue default of 3 retries and rethrows after logging.
- Schedules left behind by a job that no longer exists are removed when the plugin starts.
- Jobs start after every plugin has initialised. A job registered in `afterPluginsReady` starts right after that hook.
- `queueManager` stays available for dynamic per-record schedules (for example one schedule per health check assignment).

## Implementing Custom Queue Plugins

This section guides you through creating a custom queue plugin, such as a Redis-based backend.

### Step 1: Define Your Configuration Schema

Use Zod to define the plugin's configuration:

```typescript
import { z } from 'zod';

const redisConfigSchema = z.object({
  host: z.string().default('localhost').describe('Redis server hostname'),
  port: z.number().min(1).max(65535).default(6379).describe('Redis server port'),
  password: z.string().optional().describe('Redis password (if required)'),
  db: z.number().min(0).default(0).describe('Redis database number'),
  maxRetries: z.number().min(0).default(3).describe('Default max retries for jobs'),
});

export type RedisQueueConfig = z.infer<typeof redisConfigSchema>;
```

### Step 2: Implement the Queue Interface

Create a class that implements the `Queue<T>` interface:

```typescript
import { Queue, QueueJob, QueueConsumer, ConsumeOptions, QueueStats } from '@checkstack/queue-api';

export class RedisQueue<T> implements Queue<T> {
  private redis: Redis;
  private stopped = false;

  constructor(private name: string, private config: RedisQueueConfig) {
    // Initialize Redis connection
    this.redis = new Redis({
      host: config.host,
      port: config.port,
      password: config.password,
      db: config.db,
    });
  }

  async enqueue({
    data,
    options,
  }: {
    data: T;
    options?: { priority?: number; delaySeconds?: number; jobId?: string };
  }): Promise<string> {
    const jobId = options?.jobId ?? crypto.randomUUID();
    const job: QueueJob<T> = {
      id: jobId,
      data,
      priority: options?.priority ?? 0,
      timestamp: new Date(),
      attempts: 0,
    };

    // Check for duplicates
    if (options?.jobId) {
      const exists = await this.redis.exists(`job:${this.name}:${jobId}`);
      if (exists) return jobId;
    }

    // Store job data
    await this.redis.set(`job:${this.name}:${jobId}`, JSON.stringify(job));

    // Add to priority queue
    const score = options?.priority ?? 0;
    const member = jobId;
    
    if (options?.delaySeconds) {
      const availableAt = Date.now() + options.delaySeconds * 1000;
      await this.redis.zadd(`delayed:${this.name}`, availableAt, member);
    } else {
      await this.redis.zadd(`queue:${this.name}`, -score, member); // Negative for descending
    }

    return jobId;
  }

  async consume({
    consumer,
    options,
  }: {
    consumer: QueueConsumer<T>;
    options: ConsumeOptions;
  }): Promise<void> {
    // Register consumer and start polling loop
    // Implementation details omitted for brevity
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await this.redis.quit();
  }

  async getStats(): Promise<QueueStats> {
    const pending = await this.redis.zcard(`queue:${this.name}`);
    const delayed = await this.redis.zcard(`delayed:${this.name}`);
    // Implementation details omitted
    return { pending: pending + delayed, processing: 0, completed: 0, failed: 0, consumerGroups: 0 };
  }
}
```

### Step 3: Implement the QueuePlugin Interface

Create the plugin class:

```typescript
import type {
  CreateQueueArgs,
  Queue,
  QueueCapabilities,
  QueuePlugin,
} from '@checkstack/queue-api';

export class RedisQueuePlugin implements QueuePlugin<RedisQueueConfig> {
  // Persisted as the active-backend id: never rename it.
  id = 'redis';
  label = 'Redis queue';
  description = 'Production-ready queue backed by Redis';
  config = new Versioned({ version: 1, schema: redisConfigSchema });
  // Declared, never inferred from the id: the settings page warns for a
  // backend that is not distributed.
  capabilities: QueueCapabilities = {
    distributed: true,
    persistent: true,
    recurring: true,
    delay: true,
    priority: true,
  };

  createQueue<T>({ name, config }: CreateQueueArgs<RedisQueueConfig>): Queue<T> {
    return new RedisQueue<T>(name, config);
  }
}
```

#### Report the connection test as an outcome

`Queue.testConnection()` answers with a `ConnectionTestOutcome` from `@checkstack/common`. The queue settings page runs it through the `queue.testConnection` RPC against the draft config before it is saved, and `setActiveBackend` refuses to switch when it fails. Return `ok: false` when the check completed and the backend is not usable; a thrown error is reported as a failed outcome too.

```typescript
async testConnection(): Promise<ConnectionTestOutcome> {
  try {
    await this.redis.ping();
    return { ok: true, message: `Connected to Redis at ${this.config.host}.` };
  } catch (error) {
    return {
      ok: false,
      message: `Cannot reach Redis at ${this.config.host}.`,
      details: extractErrorMessage(error),
    };
  }
}
```

### Step 4: Register the Plugin

In your backend plugin:

```typescript
import {
  createBackendPlugin,
  coreServices,
  queueBackendExtensionPoint,
} from '@checkstack/backend-api';
import { RedisQueuePlugin } from './redis-queue-plugin';
import { pluginMetadata } from './plugin-metadata';

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      // The queue manager needs the backends registered: initialize first.
      contributes: [queueBackendExtensionPoint],
      init: async ({ logger }) => {
        logger.debug('🔌 Registering Redis Queue Plugin...');
        env.getExtensionPoint(queueBackendExtensionPoint).register(
          new RedisQueuePlugin(),
        );
      },
    });
  },
});
```

### Step 5: Consumer Group Support

To support consumer groups properly:

- **Track group state** (which jobs each group has processed)
- **Implement round-robin selection** within each group
- **Ensure broadcast semantics** (each group gets a copy of each job)
- **Handle per-group retries** independently

In Redis, you might use:
- `SET` for each group's processed job IDs: `processed:{queue}:{group}`
- `LIST` for consumers in each group: `consumers:{queue}:{group}`
- `HASH` for consumer metadata (max retries, etc.)

### Step 6: Testing Your Plugin

Create comprehensive tests covering:

- **Basic enqueue/consume flow**
- **Priority ordering**
- **Delayed job execution**
- **Job deduplication via jobId**
- **Consumer group isolation** (work queue vs broadcast)
- **Retry logic and exponential backoff**
- **Graceful shutdown**
- **Statistics accuracy**

Example test structure:

```typescript
import { describe, test, expect } from 'bun:test';
import { RedisQueue } from './redis-queue';

describe('RedisQueue', () => {
  test('should process jobs in priority order', async () => {
    const queue = new RedisQueue('test', defaultConfig);
    const processed: number[] = [];

    await queue.consume({
      consumer: async (job) => {
        processed.push(job.data as number);
      },
      options: { consumerGroup: 'test-group' },
    });

    await queue.enqueue({ data: 1, options: { priority: 5 } });
    await queue.enqueue({ data: 2, options: { priority: 10 } });
    await queue.enqueue({ data: 3, options: { priority: 1 } });

    await sleep(100);
    expect(processed).toEqual([2, 1, 3]); // Highest priority first
  });

  // More tests...
});
```

---

## Practical Examples

### Example 1: InMemoryQueue Reference Implementation

The `InMemoryQueue` is a complete, production-ready implementation suitable for single-instance deployments. Let's examine key implementation details:

#### Configuration

```typescript
const configSchema = z.object({
  concurrency: z
    .number()
    .min(1)
    .max(100)
    .default(10)
    .describe('Maximum number of concurrent jobs to process'),
  maxQueueSize: z
    .number()
    .min(1)
    .default(10_000)
    .describe('Maximum number of jobs that can be queued'),
  delayMultiplier: z
    .number()
    .min(0)
    .max(1)
    .default(1)
    .describe('Delay multiplier (default: 1). Only change for testing purposes - set to 0.01 for 100x faster test execution.'),
  heartbeatIntervalMs: z
    .number()
    .min(0)
    .default(5000)
    .describe('Interval for heartbeat checks that recover jobs after system sleep/wake (0 to disable).'),
});
```

#### Constructor

The `InMemoryQueue` constructor requires a `Logger` instance for diagnostic output:

```typescript
import { InMemoryQueue } from '@checkstack/queue-memory-backend';
import type { Logger } from '@checkstack/backend-api';

const queue = new InMemoryQueue<MyJobData>(
  'my-queue-name',
  {
    concurrency: 10,
    maxQueueSize: 100,
    heartbeatIntervalMs: 5000,
  },
  logger  // Required: Logger instance for debug/error output
);
```

#### Testing Configuration: delayMultiplier

The `delayMultiplier` configuration option allows tests to run significantly faster by reducing all time-based delays:

**Purpose:**
- In production, `delayMultiplier` defaults to `1` (normal delays)
- In tests, set to `0.01` for 100x faster execution (2s delay → 20ms)

**Affected delays:**
- `startDelay` in `enqueue()` - Jobs become available sooner
- Exponential backoff in retry logic - Retries happen faster
- `intervalSeconds` in recurring jobs - Jobs repeat more quickly

**Implementation guidance for queue plugins:**

1. **Add to config schema** (optional but recommended for development/test backends):
   ```typescript
   delayMultiplier: z.number().min(0).max(1).default(1)
     .describe('Delay multiplier (default: 1). Only change for testing purposes.')
   ```

2. **Apply to all delay calculations:**
   ```typescript
   // In enqueue()
   const delayMs = options.startDelay * 1000 * (this.config.delayMultiplier ?? 1);
   
   // In retry logic
   const retryDelay = Math.pow(2, job.attempts) * 1000 * (this.config.delayMultiplier ?? 1);
   ```

3. **Update tests to use faster delays:**
   ```typescript
   const queue = new InMemoryQueue('test-queue', {
     concurrency: 10,
     maxQueueSize: 100,
     delayMultiplier: 0.01, // 100x faster for testing
   });
   
   // Wait 50ms instead of 5s
   await new Promise(r => setTimeout(r, 50));
   ```

> **Note:** Production queue backends like BullMQ may not need `delayMultiplier` since delays are typically handled by the external system (Redis). The option is most useful for in-process queue implementations used in development and testing.


#### Consumer Group State Tracking

```typescript
interface ConsumerGroupState<T> {
  consumers: Array<{
    id: string;
    handler: QueueConsumer<T>;
    maxRetries: number;
  }>;
  nextConsumerIndex: number;      // For round-robin
  processedJobIds: Set<string>;   // Track processed jobs per group
}

private consumerGroups = new Map<string, ConsumerGroupState<T>>();
```

#### Job Selection Logic

```typescript
private async processNext(): Promise<void> {
  const now = new Date();

  // For each consumer group, find an unprocessed job
  for (const [groupId, groupState] of this.consumerGroups.entries()) {
    // Find next unprocessed job that is available (not delayed)
    const job = this.jobs.find(
      (j) => !groupState.processedJobIds.has(j.id) && j.availableAt <= now
    );

    if (!job) continue;

    // Mark as processed by this group
    groupState.processedJobIds.add(job.id);

    // Select consumer via round-robin
    const consumerIndex = groupState.nextConsumerIndex % groupState.consumers.length;
    const selectedConsumer = groupState.consumers[consumerIndex];
    groupState.nextConsumerIndex++;

    // Process asynchronously
    void this.processJob(job, selectedConsumer, groupId, groupState);
  }

  // Remove fully processed jobs (all groups have seen them)
  this.jobs = this.jobs.filter((job) => {
    return ![...this.consumerGroups.values()].every((group) =>
      group.processedJobIds.has(job.id)
    );
  });
}
```

#### Retry with Exponential Backoff

```typescript
private async processJob(job, consumer, groupId, groupState): Promise<void> {
  await this.semaphore.acquire();
  this.processing++;

  let isRetrying = false;

  try {
    await consumer.handler(job);
    this.stats.completed++;
  } catch (error) {
    if (job.attempts < consumer.maxRetries) {
      job.attempts++;
      isRetrying = true;

      // Remove from processed set to allow retry
      groupState.processedJobIds.delete(job.id);

      // Re-add to queue
      this.jobs.splice(insertIndex, 0, job);

      // Schedule retry with exponential backoff
      const delay = Math.pow(2, job.attempts) * 1000;
      setTimeout(() => {
        if (!this.stopped) void this.processNext();
      }, delay);
    } else {
      this.stats.failed++;
    }
  } finally {
    this.processing--;
    this.semaphore.release();

    // Continue processing (unless this is a retry)
    if (!isRetrying && !this.stopped) {
      void this.processNext();
    }
  }
}
```

**Key Takeaways:**
- Semaphore controls concurrency
- Consumer groups maintain independent processed job sets
- Failed jobs are removed from the processed set and re-added to the queue
- Exponential backoff prevents retry storms

### Example 2: Redis-Based Queue Plugin (Conceptual)

For distributed deployments, a Redis-based plugin provides:

- **Persistence**: Jobs survive instance restarts
- **Shared state**: All instances see the same queue
- **Atomic operations**: Redis commands ensure consistency

**Conceptual structure:**

```typescript
class RedisQueue<T> implements Queue<T> {
  // Redis keys:
  // - job:{queue}:{jobId} → Job data (hash)
  // - queue:{queue}:pending → Sorted set (score = -priority)
  // - queue:{queue}:delayed → Sorted set (score = availableAt timestamp)
  // - queue:{queue}:processing:{group} → Set of job IDs currently processing
  // - queue:{queue}:processed:{group} → Set of job IDs processed by group
  // - queue:{queue}:consumers:{group} → List of consumer IDs

  async enqueue({ data, options }) {
    // 1. Check for duplicate jobId
    // 2. Store job data as hash
    // 3. Add to pending or delayed sorted set
    // 4. Publish notification to consumers
  }

  async consume({ consumer, options }) {
    // 1. Register consumer in group list
    // 2. Start polling loop with BLPOP or Pub/Sub
    // 3. Claim job atomically using Lua script
    // 4. Process and update state
  }

  // Use Lua scripts for atomic operations (claim, retry, complete)
}
```

**Advantages:**
- Multi-instance coordination out of the box
- No single point of failure (with Redis clustering)
- Rich ecosystem (monitoring tools, dashboards)

### Example 3: Common Usage Patterns

#### Pattern 1: Periodic Health Checks (Using Native Recurring Jobs)

```typescript
// In healthcheck-backend plugin
async function scheduleHealthCheck(queueManager: QueueManager, configId: string, systemId: string, intervalSeconds: number) {
  const queue = queueManager.getQueue<HealthCheckData>('health-checks');
  
  // Use deterministic job ID for deduplication
  const jobId = `healthcheck:${configId}:${systemId}`;
  
  // Schedule as recurring job - the queue handles rescheduling automatically
  await queue.scheduleRecurring({
    data: { configId, systemId },
    options: {
      jobId,
      intervalSeconds,
      startDelay: 0, // Run immediately the first time
    },
  });
}

// Consumer (work-queue mode - only one instance runs each check)
const queue = queueManager.getQueue<HealthCheckData>('health-checks');
await queue.consume({
  consumer: async (job) => {
    const { configId, systemId } = job.data;

    // Execute health check
    const result = await runHealthCheck(configId, systemId);

    // Store result
    await saveHealthCheckResult(systemId, result);

    // No need to manually reschedule - scheduleRecurring handles this!
  },
  options: {
    consumerGroup: 'health-checks',  // Shared group = work queue
    maxRetries: 0,                    // Don't retry (next interval will run anyway)
  },
});
```

#### Pattern 2: Distributed Access Sync

```typescript
// Broadcast pattern - all instances must sync
const queue = queueManager.getQueue<AccessRuleSyncData>('access-sync');

await queue.consume({
  consumer: async (job) => {
    const { userId, roles } = job.data;

    // Update local access cache
    await accessCache.refresh(userId, roles);
  },
  options: {
    consumerGroup: `access-sync:${instanceId}`, // Unique per instance = broadcast
    maxRetries: 3,
  },
});

// Trigger sync from one instance
await queue.enqueue({ data: { userId: '123', roles: ['admin', 'editor'] } });
// All instances receive and process this
```

#### Pattern 3: Background Data Export

```typescript
// High-priority work queue for user-triggered exports
const queue = queueManager.getQueue<ExportJob>('exports');

await queue.consume({
  consumer: async (job) => {
    const { userId, systemIds, format } = job.data;

    // Generate export file
    const filePath = await generateExport(systemIds, format);

    // Notify user
    await sendExportReady(userId, filePath);
  },
  options: {
    consumerGroup: 'exports',  // Work queue - any instance can handle
    maxRetries: 3,
  },
});

// User triggers export (high priority)
await queue.enqueue({
  data: { userId, systemIds, format: 'csv' },
  options: { priority: 100 }, // Higher than routine tasks
});
```

---

## Best Practices

### Define Consumers in `afterPluginsReady`

Queue consumers should be defined in the `afterPluginsReady` lifecycle hook rather than `init`. This ensures:

1. **Access to `emitHook`**: The `emitHook` function for emitting integration events is only available in `afterPluginsReady`
2. **All plugins initialized**: Other plugins' routers and services are available for RPC calls
3. **Consistent pattern**: All queue setup happens in one place, making the code easier to understand

**Recommended pattern:**

```typescript
env.registerInit({
  schema,
  deps: {
    queueManager: coreServices.queueManager,
    signalService: coreServices.signalService,
    // ... other deps
  },
  init: async ({ database, rpc }) => {
    // Phase 2: Register routers and services
    // Do NOT set up queue consumers here
    rpc.registerRouter({ router, contract });
  },
  afterPluginsReady: async ({ queueManager, signalService, emitHook }) => {
    // Phase 3: Set up queue consumers and schedule recurring jobs
    const queue = queueManager.getQueue<MyJobPayload>('my-queue');

    // Consumer has access to emitHook for integration events
    await queue.consume({
      consumer: async (job) => {
        // Process job...
        const result = await processJob(job.data);

        // Emit integration event (only available in afterPluginsReady!)
        await emitHook({
          hook: myHooks.jobCompleted,
          payload: { jobId: job.id, result },
        });

        // Send real-time signal
        await signalService.broadcast({
          signal: MY_JOB_COMPLETED,
          payload: { jobId: job.id },
        });
      },
      options: {
        consumerGroup: 'my-worker',
        maxRetries: 3,
      },
    });

    // Schedule recurring job
    await queue.scheduleRecurring({
      data: {},
      options: {
        jobId: 'my-recurring-job',
        intervalSeconds: 60,
      },
    });
  },
});
```

> **Why not `init`?** The `emitHook` function is not available during `init` because the integration event system hasn't finished initializing. Defining consumers in `init` means you cannot emit integration events from job handlers.

---


## Summary

The Checkstack Queue system provides a powerful, flexible foundation for asynchronous task processing:

- **Pluggable architecture** allows swapping backends without code changes
- **Consumer groups** enable both work-queue and broadcast patterns
- **Built-in reliability** with retries, exponential backoff, and graceful shutdown
- **Priority and delayed execution** for fine-grained control
- **Job deduplication** prevents duplicate work in distributed environments

By implementing the `QueuePlugin` interface, you can integrate any backend (Redis, RabbitMQ, AWS SQS, etc.) while maintaining a consistent API for the rest of your application.

For reference implementations, see:
- [`InMemoryQueue`](https://github.com/enyineer/checkstack/blob/main/plugins/queue-memory-backend/src/memory-queue.ts) - Complete working example
- [`Queue API`](https://github.com/enyineer/checkstack/blob/main/core/queue-api/src/queue.ts) - Core interfaces
- [`QueuePlugin Interface`](https://github.com/enyineer/checkstack/blob/main/core/queue-api/src/queue-plugin.ts) - Plugin contract
