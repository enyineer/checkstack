---
title: "Health check execution and scheduling"
description: "How the platform runs health checks: one job per environment, a reconciler, the system rollup and a separate lane for slow checks."
---

You do not need this page to write a plugin. It explains how the platform runs checks.

Health checks run as recurring queue jobs. This page describes how those jobs
are scheduled, how the per-system rollup is kept up to date, and how the
slow-check bulkhead stops a slow or unreachable check from starving the healthy
ones.

## One recurring job per environment slice

A health-check configuration is assigned to one or more catalog systems, and
each system resolves to one or more effective environments. The unit of
execution is a single `(configuration, system, environment)` **slice**: one
recurring queue job per slice, each holding a concurrency slot only for its own
probe.

Job IDs encode the slice so the queue can dedupe them:

```ts
// core/healthcheck-backend/src/queue-executor.ts
encodeHealthCheckJobId({ configId, systemId, environmentId });
// -> "healthcheck:<config>:<system>"          (env-less slice)
// -> "healthcheck:<config>:<system>:<env>"    (per-environment slice)
```

The executor is single-environment: a tick validates its payload's
`environmentId` against the slice's *current* effective environment set and
skips stale ticks (an environment that was removed from the system since the job
was scheduled). It never fans out over environments inside one tick, so a slow
environment can never stall its siblings, and one failing environment never
gates the whole system.

> [!NOTE]
> `HealthCheckJobPayload.environmentId` is required. Recurring health-check job
> IDs are per-environment. This is an internal queue contract with no external
> package API surface.

## Unknown and missing strategies

Strategy ids are fully qualified: `<pluginId>.<strategyId>` (for example `healthcheck-tcp.tcp`), as listed by `healthcheck/getStrategies`. Every write of a configuration goes through `config-mutations.ts`, which refuses an id nothing is registered under with a `BAD_REQUEST` naming the id and the available ones. The same holds for collector ids and, on `createConfiguration` and `createAndAssign`, for a strategy or collector config that violates its schema. An update only checks what it changes, so a stored check whose plugin was uninstalled can still be renamed, paused or deleted.

A stored configuration whose strategy is no longer registered is not skipped. Each tick records an `unhealthy` run with an error (`Strategy <id> is not installed, so this check cannot run.`), because a probe that cannot run is a transport failure. The stored configuration is untouched, so installing the plugin again makes the next tick run normally.

```ts
// core/healthcheck-backend/src/missing-strategy.ts
buildMissingStrategyRun({ environmentId: null, strategyId: "healthcheck-tcp.tcp" });
// { status: "unhealthy", result: { metadata: { strategyMissing: true, ... } }, ... }
```

## The convergence reconciler

Rather than imperatively scheduling and unscheduling jobs from every mutation
site, the desired job set is **reconciled** k8s-controller style
(`schedule-reconciler.ts`). The reconciler derives the desired per-slice job set
from Postgres (configurations and their assignments) joined with the systems'
environments in the catalog, diffs it against what the queue currently holds,
and converges:

```ts
// pure diff, unit-tested in isolation
planReconcile({ desired, actualJobIds, actualIntervalsById, inScope });
// -> { toSchedule, toCancel, toReschedule }
```

- **Full reconcile** (at boot and every minute, the job `schedule-reconcile`):
  takes the `health:reconcile` advisory lock so only one pod converges at a
  time, then schedules missing slices, reschedules interval changes, and
  **cancels orphans** (jobs whose slice no longer exists). It is the safety net:
  a missed event or a queue that lost its data costs at most a minute.
- **System-scoped reconcile**: the same for the affected systems only, right
  after a change. Assignment and configuration writes (UI, API, GitOps and
  automations) call it, and `catalog-changes.ts` does when a system's
  environments change. Deleting an environment starts a full one.

Which slices an assignment has is decided in one place,
`resolveRunSlices` (`effective-environments.ts`), for the reconciler, the
executor, satellites, push checks and `run_now`:

| Selection | System's environments | Runs |
| --- | --- | --- |
| all (`null`) | some | one per environment |
| all (`null`) | none | one without an environment |
| none (`[]`) | any | one without an environment |
| specific | at least one matches | one per match |
| specific | none matches | **none** |

A failed read of the catalog or the database is never "nothing there": the
reconcile throws before it changed anything, and the next run tries again.

The reconcile also closes the open problem of every slice nothing checks
anymore (the check was removed, turned off, paused, or moved to other
environments), because no later run would close it.

A paused check keeps its jobs; the executor skips the tick. `run_now` bypasses
the recurring set and enqueues one one-off job per slice.

## The event-driven rollup

Every badge, SLO rule, and dependency-map node reads the **bare `<systemId>`
health entity** - the system rollup. Recomputing that rollup inline on every
per-environment tick would re-derive the same value once per environment per
tick. Instead a debounced consumer owns it (`rollup-consumer.ts`):

- It subscribes to per-environment health changes via `onEntityChanged` on a
  work-queue worker group, filtered to per-environment entity ids (the bare
  rollup id is skipped to avoid a feedback loop).
- It debounces by enqueuing onto a dedicated queue with a time-bucketed job id
  (`healthrollup:<systemId>:<bucket>`), so a burst of environment changes
  collapses to **one** rollup recompute per system per window.
- The recompute rebuilds the bare rollup entity and, on a status change,
  invalidates the cache and broadcasts `SYSTEM_STATUS_CHANGED`.

Notifications stay owned by the per-environment runs. The consumer never
notifies, so the system-level notification is **structurally deduplicated** - a
system going unhealthy across three environments does not emit three rollup
notifications.

## The slow-check bulkhead

A single correlated outage - a downed host behind 60 checks, all timing out -
can pin a concurrency slot per check for the full timeout and let the backlog
climb unbounded while healthy checks wait. The bulkhead
(`slow-check-admission.ts`) prevents that.

For each slice the admission logic classifies the recent runs of the core. Runs
that a satellite reported for the same slice do not count:

- A **healthy** slice is never gated: it always runs at the full configured
  timeout.
- A **suspect** slice (its last K runs were slow transport failures that held
  the slot ~the full timeout) is admitted to a capped, **pod-local lane**
  (single-flight per slice), and probed with an **adaptive timeout** shrunk
  toward its own healthy-latency baseline.
- A **heavy** slice (its strategy declares `capabilities.heavy`, such as a
  browser) takes a slot for every run, in a lane of its own strategy, so hanging
  checks cannot keep browser checks from running. The lane is no larger than the
  strategy's `capabilities.maxConcurrent`.
- When the lane is at capacity (`lane_full`), the run is **deferred**: it frees
  its worker slot and starts when it is its turn, first come, first served. A
  slice waits at most once, so later ticks do not pile up and no slice starves.
- When a prior run of the same slice is still in flight (`in_flight`), the tick
  is skipped.

Both cases increment `checkstack.healthcheck.deferred{reason}`.

A failed run that had a shortened timeout stores it as
`metadata.shortenedTimeoutMs`. The classifier compares a run's latency with the
timeout that run had, so a shortened probe that timed out still counts as slow
and the slice stays in the lane.

The adaptive timeout has four deadlock guardrails so a check whose legitimate
runs are slow can never have its timeout shrunk below what it needs:

1. **No baseline, no shrink** - without a healthy-latency sample, run at the full
   timeout.
2. **Healthy-only baseline** - the baseline is computed from healthy runs only,
   never from the slow failures.
3. **Periodic full-timeout recovery probe** - every Nth suspect run re-probes at
   the full timeout so a recovered check is detected.
4. **Absolute floor** - the timeout never shrinks below a hard floor.

Deferral records *nothing* (no synthetic unhealthy run) so the bulkhead never
manufactures a health signal; it only decides *when* a probe runs.

## Scale correctness

- The rollup's current state is read from durable, shared storage (the plugin's
  Postgres tables), so every pod reads the same answer.
- The suspect lane is **pod-local** infrastructure (a semaphore that gates *this*
  pod's concurrency), not a source of truth - it is bookkeeping, and deferral
  records nothing durable.
- The reconciler and rollup consumer both coordinate across pods via advisory
  locks and queue-id dedup, so N pods sharing one database converge to one
  correct job set and one rollup recompute per window.
