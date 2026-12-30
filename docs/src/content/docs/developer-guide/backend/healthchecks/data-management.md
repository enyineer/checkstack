---
title: "Health check data"
description: "Tiered storage model, retention defaults, and aggregation pipeline that power health check history and trends."
---

Check runs are stored raw for a few days and as hourly and daily summaries after that. For a strategy or collector you need two parts of this page: [Aggregation process](#aggregation-process) and [Handle missing data](#handle-missing-data). The rest explains how the platform stores runs.

## Three tiers

Data flows through three distinct tiers, each optimized for different use cases:

| Tier | Storage Table | Default Retention | Contents | Use Case |
|------|---------------|-------------------|----------|----------|
| **Raw** | `health_check_runs` | 7 days | Full run data including strategy-specific `result` JSONB | Recent diagnostics, per-run analysis |
| **Hourly** | `health_check_aggregates` | 30 days | Bucketed summaries with `aggregatedResult` | Medium-term trending, detailed charts |
| **Daily** | `health_check_aggregates` | 365 days | Daily summaries (core metrics only) | Long-term trending, capacity planning |

## Aggregation process

### Automatic metrics

The platform automatically calculates these metrics for each bucket:

- **Run Counts**: `runCount`, `healthyCount`, `degradedCount`, `unhealthyCount`
- **Success rate**: Calculated as `healthyCount / runCount`
- **Latency Statistics**: `avgLatencyMs`, `minLatencyMs`, `maxLatencyMs`, `p95LatencyMs`

The run statistics (`getRunStats`, `getBulkRunStats`) compute `p95LatencyMs` for the asked window from the raw runs, and for older hours from the latency distribution stored in each hourly summary. Daily summaries have no distribution, so `p95LatencyMs` is absent for a window or bucket that reaches into them. Runs without a latency (for example a missed push call) do not count for `avgLatencyMs`: every summary stores the number of runs that recorded one (`latencyCount`). Daily summaries made before this count was stored count all of their runs. Pass `percentiles: false` to `getBulkRunStats` when you only need counts and uptime.

### Your own metrics

Each run is merged into the current bucket with `mergeResult({ existing, run })`. The fields it fills come from `aggregatedResult`. Both are part of the interface, so a strategy or collector without them does not compile. [Health check strategies](/checkstack/developer-guide/backend/healthchecks/strategies/) shows how to declare the fields and write the merge.

> [!NOTE]
> The `merge*` helpers take one object: `mergeAverage({ existing, value })`, `mergeRate({ existing, success })`, `mergeCounter({ existing, increment })`, `mergeMinMax({ existing, value })`. When buckets are combined, the platform calls `aggregatedResult.mergeAggregatedStates({ a, b })`, which uses the state mergers (`mergeAverageStates({ a, b })` and so on) of your fields.
>
> Pass `undefined` for a run that did not measure the value, never 0. A bucket in which no run measured it then shows no value in the charts.

## Retention job

A daily background job manages the data lifecycle:

### Stage 1: Raw → Hourly

1. Identifies raw runs older than `rawRetentionDays`
2. For each run, calls `strategy.mergeResult({ existing, run })` to incrementally aggregate
3. Upserts into `health_check_aggregates` with `bucketSize: 'hourly'`
4. Deletes processed raw runs

### Stage 2: Hourly → Daily

1. Identifies hourly aggregates older than `hourlyRetentionDays`
2. Groups hourly buckets by day
3. Calculates the average latency over the runs that recorded one: `SUM(latencySumMs) / SUM(latencyCount)`
4. Keeps global min/max latency across all hourly buckets
5. Inserts daily aggregate (note: P95 and `aggregatedResult` are dropped, **except** per-assertion pass/fail counts - see below)
6. Deletes processed hourly aggregates

> [!NOTE]
> Per-assertion pass/fail counts are the **only** `aggregatedResult` content that
> survives the daily rollup. They live under the platform-owned top-level
> `assertions` key of `aggregatedResult` and are merged additively across the
> day's hourly buckets, so long-term assertion pass-rate history stays intact
> even after strategy-specific aggregated data is dropped. The rest of
> `aggregatedResult` (strategy/collector display fields) is not carried into
> daily buckets. See
> [Assertion outcomes and analytics](/checkstack/developer-guide/backend/healthchecks/collectors/#assertion-outcomes-and-analytics)
> for the shape.

### Stage 3: Expired cleanup

Deletes daily aggregates older than `dailyRetentionDays`.

### Run captures

A collector may attach a transient `_capture` (body and headers) to its result. The capture is built in ONE place, `postProcessCollectorResult`, for local runs, satellite results and "Test now" alike: assertions are evaluated on the raw result, then every secret value of the check (strategy and collector config secrets, resolved `secretEnv`) is masked out of the result, the failure message and the capture before the 64 KiB cap is applied, so a secret the target echoes back is never stored. A guard test (`run-capture.guard.test.ts`) fails if `buildCollectorCapture` gains another call site. Header names that look sensitive are masked by pattern (`isSensitiveHeaderName`): any name containing auth, api key, access/functions/subscription key, token, secret, password, credential, signature, cookie, session, csrf/xsrf or private key, ignoring case and `-_.`. Every run insert path (the queue executor and satellite ingest) lifts the capture out of the result with `liftRunCaptures` before the run row is written and stores it in `health_check_run_captures` in the same transaction (`storeRunCaptures`). A malformed capture (for example a forged satellite payload) is dropped.

- A failing run (degraded or unhealthy) keeps its capture for as long as the run exists. The foreign key is `ON DELETE CASCADE`, so the raw-run delete above removes captures with their runs.
- A healthy capture replaces the previous healthy capture of the same check, system, environment and location, so passing runs cost one row per slice.

`getRunCaptures({ runId })` is authorized exactly like `getRunById` (`readAuthorizedRun`): on the fetched run's own configuration and system, returning nothing to a caller who cannot read it.

### Stage 4: State-transition prune

Deletes `health_check_state_transitions` rows older than the longest `rawRetentionDays` across a system's assignments, but always keeps the most recent row of every environment so the "in current status since" timestamp never blanks for an active streak.

## Aggregate state transitions

The `health_check_state_transitions` table records every aggregate health-status transition for a system (for example `healthy` -> `degraded` -> `unhealthy` -> `healthy`). One row is written wherever an aggregate transition is detected, at the same point the `systemHealthChanged` hook fires.

Unlike `health_check_unhealthy_transitions` (which is unhealthy-only, written by flapping detection, and pruned with raw runs), this table is unconditional and covers all statuses. It is the source of truth for "how long has this system been in its current status?", which powers the automation sensing layer.

| Column | Meaning |
|--------|---------|
| `systemId` | The system whose aggregate status changed |
| `configurationId` | The check whose run drove the transition |
| `fromStatus` | Previous aggregate status (`null` on the first recorded transition) |
| `toStatus` | New aggregate status |
| `transitionedAt` | When the transition occurred |

## Health-state provider

The health-state provider exposes the live, computed health snapshot any plugin needs to answer "is this system unhealthy, and for how long?" without re-deriving the math. These are service-typed RPCs (backend-to-backend) on `HealthCheckApi`.

```typescript
import { HealthCheckApi, type HealthStateResponse } from "@checkstack/healthcheck-common";

const healthChecks = rpcClient.forPlugin(HealthCheckApi);

const state: HealthStateResponse = await healthChecks.getHealthState({
  systemId,
  configurationId, // optional: one check instead of the whole system
});

// Resolves many systems against one shared timestamp,
// which avoids N+1 calls from dashboards and multi-system automation rules.
const { states } = await healthChecks.getBulkHealthState({ systemIds });
```

```ts
interface HealthStateResponse {
  status: "healthy" | "degraded" | "unhealthy" | "unknown";
  inStatusSince: Date | null; // null when no transition was recorded
  inStatusForMs: number; // 0 when inStatusSince is null
  latencyMs?: number; // newest run
  avgLatencyMs?: number; // windowed (hourly aggregates)
  p95LatencyMs?: number; // windowed
  successRate?: number; // windowed, 0 to 1
  lastRunAt?: Date;
  inMaintenance: boolean; // suppression-agnostic
  transitionsInWindow: number; // status changes in the trailing window
  transitionWindowMinutes: number; // the window that was used, default 60
  evaluatedAt: Date;
}
```

`status` reflects the single check when `configurationId` is supplied, otherwise the aggregate. `inStatusSince` / `inStatusForMs` come from the aggregate state-transition table; `inMaintenance` comes from the maintenance plugin's suppression-agnostic `hasActiveMaintenance` RPC.

> [!NOTE]
> The provider is fail-safe by design. A missing transition row yields `inStatusSince: null` (never throws), and a maintenance-plugin error fails open to `inMaintenance: false` so a downstream outage never wedges health-state reads.

## Configurable retention

Retention can be customized per system-assignment via the `RetentionConfig` schema:

```typescript
const RetentionConfigSchema = z.object({
  /** Days to keep raw run data (1-30, default: 7) */
  rawRetentionDays: z.number().int().min(1).max(30).default(7),
  /** Days to keep hourly aggregates (7-90, default: 30) */
  hourlyRetentionDays: z.number().int().min(7).max(90).default(30),
  /** Days to keep daily aggregates (30-1095, default: 365) */
  dailyRetentionDays: z.number().int().min(30).max(1095).default(365),
});
```

> [!IMPORTANT]
> The platform enforces a strict hierarchy: `rawRetentionDays < hourlyRetentionDays < dailyRetentionDays`. Violations result in a `BAD_REQUEST` error.

### Procedures

| Endpoint | Description |
|----------|-------------|
| `getRetentionConfig` | Get current retention settings for an assignment |
| `updateRetentionConfig` | Update retention settings (pass `null` to reset to defaults) |

## On-the-fly aggregation

For unified chart rendering, the system uses cross-tier aggregation to query from raw, hourly, and daily storage so that every run is counted exactly once:

1. **Target Points**: Frontend requests a fixed number of data points (e.g., 500)
2. **Dynamic Bucket Calculation**: `(endDate - startDate) / targetPoints` determines bucket interval
3. **Tier Selection**: Automatically queries the appropriate tier(s) based on interval
4. **One source per span**: an hour (or day) is read from the raw runs while all of them are still stored, and from its summary otherwise
5. **Re-aggregation**: Merged data is re-aggregated to match target bucket interval

```typescript
// Service method signature
async getAggregatedHistory(
  props: {
    systemId: string;
    configurationId: string;
    startDate: Date;
    endDate: Date;
    targetPoints?: number; // Default: 500
  },
  options: { includeAggregatedResult: boolean },
) {
  // ...
}
```

## Bulk heartbeat strips

`healthcheck.getBulkSystemHeartbeat` returns a compact status strip per system: one bucket per slot over a window, oldest first. It backs the wall screen's heartbeat strips (through triage's timeline extension point) and is meant for any "last N hours at a glance" surface.

```ts
// POST /rest/healthcheck/getBulkSystemHeartbeat
type HeartbeatInput = {
  systemIds: string[];           // at most 200 (MAX_HEARTBEAT_SYSTEMS)
  startDate: Date;               // window start; window at most 31 days
  endDate: Date;
  buckets: number;               // 12..96
  environmentId?: string | null; // only runs in this environment
};
type HeartbeatOutput = {
  heartbeats: Record<string, Array<{
    start: string; // ISO bucket start
    status: "healthy" | "degraded" | "unhealthy" | "no_data";
  }>>;
};
```

- A bucket's status is the WORST run status of any of the system's checks in it; a bucket without runs is `no_data`. Maintenance is not known here; callers overlay it.
- Buckets shorter than one hour read `health_check_runs`; longer buckets read the hourly `health_check_aggregates` tier, so a 30-day strip never scans raw runs.
- The read is ONE set-based `GROUP BY (system, bucket)` query for every requested system, served by the `health_check_runs_system_time_idx (system_id, timestamp)` index. There is no per-system query.
- Results are cached per system on the shared platform cache (`heartbeat:<systemId>:...`, 30 s) and evicted whenever the system's status cache is reconciled or invalidated, so every pod serves the same strip.
- Access: `healthcheck.status` read; the result is filtered to the systems the caller can read (`parentRecord` on `catalog.system`, key `heartbeats`).

## Access

Aggregated data access follows the same tiered access model as raw data:

| Endpoint | Access | Returns |
|----------|------------|---------|
| `getAggregatedHistory` | `healthcheck.status` (global), or a team grant on the system; a team-private check also needs a grant on the check | Core metrics only (`AggregatedBucketBase`) |
| `getDetailedAggregatedHistory` | Health check manage through a team grant on the check or the system, or health check or system manage globally when neither the check nor the system is private to other teams | Core metrics + `aggregatedResult` |

## Keep aggregated results small

`aggregatedResult` is stored as JSONB for every hour of every check. Store summaries (`{ "200": 95, "500": 5 }`), never a list of all values.

## Handle missing data

The daily rollup drops `aggregatedResult`. A diagram must handle `undefined` for old data.

## Next steps

- [Custom charts](/checkstack/developer-guide/frontend/healthcheck-charts/) - Build strategy-specific visualizations
- [Extension points](/checkstack/developer-guide/frontend/extension-points/) - The general slot system
- [Queue system](/checkstack/developer-guide/backend/queue-system/) - Background job infrastructure
