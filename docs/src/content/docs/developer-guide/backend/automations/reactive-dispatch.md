---
title: "Reactive dispatch pipeline"
description: "How state changes start and wake runs: the two-stage entity-change queue, the wake index behind wait_until, and what survives a restart."
---

You do not need this page to write a plugin. It explains how the automation engine turns a state change into a run.

The automation engine reacts to state changes instead of polling for them. A change to a reactive entity flows through a two-stage work-queue pipeline that routes the change to interested triggers and waiting runs, then fans execution out across instances. Suspended `wait_until` actions are woken by a wake-index rather than re-checked on a timer, so the engine scales horizontally without N pods doing N times the redundant condition evaluation. This page is the runtime contract for that pipeline; for how a plugin produces the entity changes it consumes, see [the entity state machine](/checkstack/developer-guide/backend/automations/entity-state-machine/).

## Two-stage queue

An entity mutation through an `EntityHandle` emits a single internal `ENTITY_CHANGED` hook on a real diff. From there:

| Stage | Transport | Name / group |
|-------|-----------|--------------|
| Emit | hook | `ENTITY_CHANGED` (internal to automation-backend) |
| Stage 1 - route | `onHook` work-queue | `workerGroup: "automation-entity-route"` |
| Stage 2 - dispatch | queue | `automation-dispatch`, `consumerGroup: "automation-dispatch-run"`, `maxRetries: 3` |
| Timeout | queue job | `automation-wait-timeout`, a single job armed at the deadline |

**Stage 1 (route, one instance claims).** The `ENTITY_CHANGED` event lands on a work-queue, so exactly one instance per group claims each change. The claimer does only cheap, indexed routing and never executes a run:

- **Waiting runs** - a wake-index intersection lookup finds every `kind: "until"` wait lock whose dependency set includes the changed `${kind}:${id}` ref (or the kind-level wildcard). One Stage-2 `wake` job is enqueued per matching lock.
- **Fresh-run triggers** - the change is evaluated against the entity kind's declared triggers (`defineEntity({ triggers })`) to get the qualified trigger event id(s), and each id is fanned out to the enabled automations referencing it (`findEnabledByTriggerEvent`). One Stage-2 `trigger` job is enqueued per matching `(automation, event)` pair.

**Stage 2 (dispatch fan-out, any instance runs).** Each per-run job lands on the `automation-dispatch` queue; any instance picks one up. The handler routes on the job's `reason` to `dispatchTrigger` (a fresh run from a trigger match) or `resumeRun` (resume a suspended wait). Spreading per-run execution across the cluster keeps Stage 1 fast.

The Stage-1 payload is the validated `ENTITY_CHANGED`; the Stage-2 job is a discriminated union:

```ts
export const EntityChangedSchema = z.object({
  kind: z.string(),
  id: z.string(),
  prev: z.record(z.string(), z.unknown()).nullable(), // null on create
  next: z.record(z.string(), z.unknown()).nullable(), // null on remove (tombstone)
  delta: z.record(z.string(), z.unknown()),
  changedFields: z.array(z.string()),
  actor: ActorSchema,
  occurredAt: z.string(), // ISO
});

export const DispatchJobSchema = z.discriminatedUnion("reason", [
  z.object({
    reason: z.literal("trigger"),
    automationId: z.string(),
    triggerId: z.string(),
    ref: z.string(), // `${kind}:${id}`
    changed: EntityChangedSchema,
  }),
  z.object({
    reason: z.literal("wake"),
    runId: z.string(),
    waitLockId: z.string(),
    ref: z.string(),
    changed: EntityChangedSchema,
  }),
]);
```

## Wake-index

The wake-index makes `wait_until` fully reactive. It generalizes the wait-lock lookup so a single wait can depend on a SET of refs across any kinds, with an indexed key-intersection lookup.

```ts
export const automationWakeIndex = pgTable(
  "automation_wake_index",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    waitLockId: text("wait_lock_id")
      .notNull()
      .references(() => automationWaitLocks.id, { onDelete: "cascade" }),
    ref: text("ref").notNull(), // `${kind}:${id}`, or `${kind}:*` (wildcard)
  },
  (t) => ({
    refIdx: index("automation_wake_index_ref_idx").on(t.ref),
    lockIdx: index("automation_wake_index_lock_idx").on(t.waitLockId),
    lockRefUnique: uniqueIndex("automation_wake_index_lock_ref_unique").on(
      t.waitLockId,
      t.ref,
    ),
  }),
);
```

On suspend, the engine inserts the `automation_wait_locks` row plus one wake-index row per extracted ref, in a transaction. The Stage-1 lookup for a changed `${kind}:${id}` joins the index against the wait locks:

```sql
SELECT wl.* FROM automation_wait_locks wl
JOIN automation_wake_index wi ON wi.wait_lock_id = wl.id
WHERE wi.ref = $1 AND wl.kind = 'until';
```

A wait wakes when ANY of its refs match; the engine then re-evaluates the full condition (reading all refs from the re-enriched scope) and resumes only if it now holds.

### Reference extraction

At suspend time the engine statically walks the wait's condition and extracts the `state.*` refs it reads. Coverage:

- Structured `state` conditions read `health.systems[entity]`, yielding `health:<entity>`.
- Structured `numeric_state` conditions whose `value` is a path/template into `state.<kind>.<id>.<field>` (or the rich `health.*` snapshot) yield `state.<kind>:<id>`.
- Template-string conditions yield a ref per member-expression rooted at `state.<kind>.<id>` or `health.systems[<id>]` / `health.system`.
- `and` / `or` / `not` combinators recurse into their operands.

When the walker sees a kind but not a concrete id (a dynamic or computed key), it records a kind-level wildcard `${kind}:*` so the wait wakes on any change of that kind and re-evaluates. When extraction is wholly indeterminate (not even a kind), the result is empty and the wait falls back to the durable timeout timer only, logged at `warn` - never silent.

## Reactive wait_until

A `wait_until` that is not already satisfied suspends with a durable `kind: "until"` wait lock carrying the condition + timeout policy, its wake-index rows, and a single durable timeout timer armed at the deadline. There is no active job and no polling while it waits.

- A relevant `ENTITY_CHANGED` wakes the run via Stage 1. The engine re-enriches scope kind-agnostically: health is resolved through the RPC client into the rich `scope.health.*` snapshot (excluded from the generic entity pass so it is round-tripped at most once per scope build), and every other `state.<kind>.<id>` ref the wait depends on is resolved through each kind's `read` accessor into `scope.state.<kind>.<id>.<field>`. The engine then synchronously re-evaluates the full condition and resumes only if it now holds.
- The single timeout timer handles the deadline - one job, not a re-check loop. On timeout the run resumes (continue) or fails per `continue_on_timeout` (default `true`).
- The stalled sweeper applies the timeout policy as a backstop if the timer job is ever lost.

> [!NOTE]
> `wait_until` is reactive: it wakes when the condition becomes true and times out at the deadline. A wait is never re-checked on a timer.

## Outcome triggers

An outcome trigger (a registered outcome compiled into a trigger, see [contributing outcomes](/checkstack/developer-guide/backend/automations/extending/#contributing-outcomes-and-target-providers)) rides the same two stages. Its change deriver routes every real change of the outcome's entity kind (create, delete, or a changed field) in BOTH directions; the param-specific decision is made in Stage 2, where the automation's `target`, `behavior` and params are known.

### The gate

`evaluateOutcomeGate` (`dispatch/outcome-gate.ts`) runs at the top of `maybeStartRun` and replaces `evaluateConfig` for outcome triggers. Stage 2 threads the `EntityChanged` through `startRunsForAutomationEvent` as `outcomeSource`; an outcome trigger without a source never fires.

1. **Anchor.** `anchor({ entityId, state })` places the instance: its systems and, for a per-environment instance, its environment.
2. **Membership.** An excluded environment never matches; with environments to include, only instances in those slices match and a rollup instance (no environment) does not. The anchor systems are matched through each provider's `containsSystem`, then filtered by the `systems` provider's `filterReadable` with a reader bound to the automation's `runAs` application. A member the run-as cannot read never fires and does not count.
3. **Edge.** State outcomes fire on `!holds(prev) && holds(next)` (params from the trigger `config`); event outcomes on `matches`. A falling edge cancels a pending `for:` dwell for the same key.
4. **Behavior.** `each` fires for the member (context key = entity id). `first` / `all` go through the latch.

The gate fails closed with a logged reason when it cannot decide: no target, no run-as, invalid params, an unusable target dimension, or more than 500 resolved instances for `first` / `all`.

The run payload is the kind's domain payload plus `entity: { kind, id }`, `outcome: { id, params }`, `target: { matchedBy }` and, for `first` / `all`, `members: { holding, total }`.

### Latches for first and all

`first` fires when the holding members go from 0 to at least 1, `all` when every readable member with an instance holds (an empty target never fires). The gate enumerates the instances with `instancesFor`, reads them through the kind's durable `read` in chunks of 200, and settles the latch in `automation_target_latches` under `pg_advisory_xact_lock` keyed on (automation, trigger):

- met: fire only when `INSERT ... ON CONFLICT DO NOTHING` inserted the row, so two concurrent member changes fire exactly once;
- not met: delete the row, which re-arms the trigger.

Each latch stores a fingerprint of the trigger's event, target, behavior and config; a latch with another fingerprint is stale and treated as absent. Latches are removed when the automation is deleted (FK cascade), disabled, or when a trigger's target, behavior, event or config changes (the latch-cleanup store decorator). The stalled sweeper is the backstop: it deletes latches of gone or disabled automations, of removed or changed triggers, and of aggregates that are no longer met. It never fires.

```ts
// dispatch/latch-store.ts
const { fired } = await settleLatch({ store, automationId, triggerId, fingerprint, met });
```

### Dwell

An outcome trigger with `for:` arms its dwell with `armedStatus = "outcome"` (context key = entity id, or `target` for `first` / `all`). At expiry the dwell re-reads the instance through `entityResolverFor(kind)` and re-tests `holds` and membership, or re-evaluates the aggregate, instead of comparing a health status. The health inverse-cancel skips outcome dwells.

### Membership changes

When a target provider reports `membershipChanged` (group members, environment links, team grants), the change travels on the internal `automation.target.membership-changed` work-queue hook. The claiming pod runs every enabled `first` / `all` outcome trigger through the normal pipeline with a membership source, so a latch follows membership instead of waiting for the next member state change.

### Timers

There is no polling trigger: state-driven cases use the reactive `numeric_state` and `state` triggers and conditions over reactive entity state. Time-driven timers are not polling: `delay`, the `for:` dwell, `cron` / `interval` triggers, and the wait timeout timer. They fire on a schedule rather than re-evaluating state on an interval.

## Durability model

The pipeline is at-least-once, so idempotency guards stay and crash recovery leans on the queue backend.

- **BullMQ worker tuning.** The worker sets explicit `lockDuration: 30_000`, `stalledInterval: 30_000`, and `maxStalledCount: 1`. BullMQ automatically renews the lock at `lockDuration/2` while the processor promise is pending. Dispatch jobs are short (one run); any `delay` / `wait` suspends and releases the job rather than blocking, so no job blocks longer than `lockDuration`. A worker that dies mid-job has its lock expire and the stalled check redelivers the job once - the crash-recovery path for in-flight dispatch work.
- **The job lock and the lease have different scopes.** The BullMQ job lock guards "one worker processes this job". The lease on `automation_run_state` (`owner` and heartbeat) guards "one instance executes this run" across ALL wake paths (Stage-2 dispatch, the stalled sweeper, a manual run, a wake event). They are not interchangeable: a redelivered Stage-2 job after a crash plus a concurrent sweeper recovery can both target the same run, and only the lease separates them. Taking a lease is one conditional update, so no advisory lock or connection is held while a run executes.
- **Suspended runs need no heartbeat.** They are durable wait-locks woken by events; there is nothing to sweep. A resume re-resolves the automation's declared secret refs so a pod that did not originally run the automation re-populates the same least-privilege output-mask set.
- **An error is not an answer.** When the engine cannot read what it needs to decide about an event (the state of a target, its members, the service account), the job fails and the queue delivers it again. A first/all latch and a dwell row are consumed together with creating the run, so the repeated delivery still finds them. A run stores the delivery it is for (`dispatchKey`), so it starts once.
- **Windowed-count gate state is durable + pod-independent.** A trigger's `window: { count, minutes, refire, partitionBy? }` is evaluated in `maybeStartRun` AFTER the structured config gate + the operator `filter` (only qualifying occurrences count) and BEFORE the `for:` dwell. The partition key defaults to the trigger's built-in context key; `partitionBy` overrides it with a bare expression evaluated against the same scope `filter` uses (an empty result or eval error falls back to the built-in key, never global counting). Each qualifying occurrence appends one row to `automation_window_events` keyed `(automationId, triggerId, contextKey, eventId)` where `contextKey` is the resolved partition key; the gate then `COUNT(*)`s rows within the trailing window and fires per the re-fire policy (`every`: `count >= threshold`; `once`: `count === threshold`, the crossing edge). State-and-scale: the row lives in shared Postgres and the count is pure SQL, so every pod computes the same answer; the work-queue claim gives exactly one INSERT per emission, so there is no double-count. Rows older than the 24h schema cap are pruned by the stalled-sweeper (they can never contribute to any window). The FK cascade on `automationId` is the entire delete-lifecycle, exactly like `automation_dwell_timers`. The at-least-once caveat: a redelivered emission inserts twice, which `every` tolerates but can make `once` skip the exact edge (best-effort, fail-open).

> [!NOTE]
> These durability seams are pinned by the env-gated integration lane (the run lease, the dwell claim race, the wake-index ON CONFLICT race, BullMQ consumer-group exactly-once, and BullMQ stalled redelivery). See [the integration lane](/checkstack/developer-guide/testing/integration-lane/).
