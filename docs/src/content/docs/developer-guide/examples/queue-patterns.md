---
title: "Queue Patterns"
description: "Copy-pasteable queue snippets covering work queues, broadcast, priority, delayed jobs, and deduplication."
---

Common queue patterns expressed as runnable snippets. Each section is independent - pick the one that matches the job shape you need.

## Pattern 1: Work queue (load-balanced)

Use a shared consumer group when work should be processed by exactly one instance at a time.

```typescript
const queue = queueManager.getQueue<EmailJob>('emails');

await queue.consume({
  consumer: async (job) => {
    const { to, subject, body } = job.data;
    await sendEmail({ to, subject, body });
  },
  options: {
    consumerGroup: 'emails',  // Shared across all instances
    maxRetries: 3,
  },
});

// Any instance may pick this up
await queue.enqueue({
  data: { to: 'user@example.com', subject: 'Welcome', body: '...' },
});
```

**Key points:**

- All instances share the same `consumerGroup`
- Each message goes to exactly one instance
- Use for background work that should not be duplicated

## Pattern 2: Distributed cache sync (broadcast)

Use broadcast pattern when all instances must process each message.

```typescript
// Unique consumer group per instance = broadcast
const queue = queueManager.getQueue<AccessRuleSyncData>('access-rule-sync');

await queue.consume({
  consumer: async (job) => {
    const { userId, roles } = job.data;
    await accessCache.refresh(userId, roles);
  },
  options: {
    consumerGroup: `access-rule-sync:${instanceId}`, // Unique!
    maxRetries: 3,
  },
});

// Trigger sync (all instances receive)
await queue.enqueue({ data: { userId: '123', roles: ['admin'] } });
```

**Key points:**
- Unique `consumerGroup` per instance enables broadcast
- Every instance receives every message
- Use for cache invalidation, config updates

---

## Pattern 3: Background jobs with priority

Use priority for user-triggered tasks that should jump the queue.

```typescript
const queue = queueManager.getQueue<ExportJob>('exports');

await queue.consume({
  consumer: async (job) => {
    const { userId, systemIds, format } = job.data;
    const filePath = await generateExport(systemIds, format);
    await sendExportReady(userId, filePath);
  },
  options: {
    consumerGroup: 'exports',
    maxRetries: 3,
  },
});

// User-triggered = high priority
await queue.enqueue({
  data: { userId, systemIds, format: 'csv' },
  options: { priority: 100 },
});

// Background task = low priority
await queue.enqueue({
  data: { userId: 'system', systemIds: allIds, format: 'csv' },
  options: { priority: 1 },
});
```

**Key points:**
- Higher priority number = processed first
- Combine with work-queue for load balancing

---

## Pattern 4: Delayed execution

Schedule jobs to run after a delay.

```typescript
// Send reminder email in 24 hours
await queue.enqueue({
  data: { userId, type: 'reminder' },
  options: { startDelay: 86400 }, // seconds
});

// Rate-limited retries
await queue.enqueue({
  data,
  options: {
    startDelay: 60, // Wait 1 minute
    priority: 5,
  },
});
```

---

## Pattern 5: Job deduplication

Prevent duplicate jobs using custom job IDs.

```typescript
// Only one sync per user at a time
await queue.enqueue({
  data: { userId: '123', data: newData },
  options: { jobId: 'sync:user:123' },
});

// Second call returns existing job ID (no duplicate)
await queue.enqueue({
  data: { userId: '123', data: newerData },
  options: { jobId: 'sync:user:123' },
});
```

---

## See Also

- [Queue System Overview](/checkstack/developer-guide/backend/queue-system/)
- [Implementing Custom Queue Plugins](/checkstack/developer-guide/backend/queue-system/#implementing-custom-queue-plugins)
