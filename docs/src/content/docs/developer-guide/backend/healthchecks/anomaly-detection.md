---
title: "Anomaly detection"
description: Declare how each result field behaves, and Checkstack learns its baseline and alerts on spikes and drift.
---

Checkstack ships an adaptive, baseline-learning anomaly detector that operates on every health check result. Plugin authors do not run any detection code themselves - they only **declare intent on the schema**, and the engine does the rest.

The short version: set `x-anomaly-enabled` on every chart field. Use `false` to opt out, or `true` together with `x-anomaly-direction`:

```ts
responseTimeMs: healthResultNumber({
  "x-chart-type": "line",
  "x-chart-label": "Response time",
  "x-chart-unit": "ms",
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "lower-is-better",
}),
```

This document is the day-to-day reference for plugin authors building strategies and collectors. It covers:

- The `x-anomaly-*` schema annotations every chartable result field must carry.
- The override model (engine fallbacks → plugin schema → user field overrides).
- The life of a spike (a sudden jump or drop) and of a drift (a slow trend).
- Signals plugins can subscribe to.
- Worked examples for the four supported direction modes.
- Cold-start, false-positive, and troubleshooting guidance.

## The big picture

```text
   ┌─────────────────────────┐    every check       ┌────────────────────┐
   │ Strategy / Collector    │ ────────────────────▶│ checkCompleted hook│
   │ (your plugin)           │                       └────────┬───────────┘
   └─────────────────────────┘                                │
              │                                               ▼
              │ x-anomaly-* metadata                ┌─────────────────────┐
              │ on result schema                    │ Inline Spike Detector│
              └────────────────────┐                │ (anomaly-backend)   │
                                   ▼                └─────────┬───────────┘
                          ┌─────────────────┐                 │
                          │ healthcheck-    │                 │ µ ± 3σ check
                          │ common factory  │                 │ vs cached baseline
                          │ (healthResult*) │                 ▼
                          └─────────────────┘        ┌──────────────────┐
                                   ▲                 │ anomalies table  │
                                   │                 │ (state machine)  │
        ┌──────────────────────────┘                 └─────────┬────────┘
        │                                                      │
        │                                                      ▼ ANOMALY_STATE_CHANGED
        │  ┌─────────────────────────┐  hourly cron   ┌──────────────────┐
        └──┤ Background Baseline     │◀────────────── │ analyzer queue   │
           │ Analyzer (jobs/...)     │                └──────────────────┘
           └────────┬────────────────┘
                    │ µ, σ, slope, dominance
                    ▼
            ┌──────────────────────┐
            │ anomaly_baselines    │
            │ + cache (CacheProvider)│
            └──────────────────────┘
                    │
                    ▼
            ┌──────────────────────┐
            │ Drift Evaluator      │ |slope × n| > N·σ
            └──────────────────────┘ → kind = 'drift' rows
```

Two detectors share the same `anomalies` table:

- **Spike detector** runs inline on every check completion - fast, per-field threshold check against a cached baseline. Detects sudden jumps and drops.
- **Drift evaluator** runs hourly inside the background analyzer - checks the regression slope of the baseline window. Detects gradual creep (memory leak, slow latency degradation).

Spikes and drifts on the same metric are tracked independently (`kind = 'spike'` vs `kind = 'drift'`).

## The `x-anomaly-*` annotations

Every chartable health-result field **must** declare its anomaly behavior. The type system enforces this - see the discriminated union `HealthResultMeta` in [core/common/src/chart-types.ts](https://github.com/enyineer/checkstack/blob/main/core/common/src/chart-types.ts).

### Write the result schema

Use the `healthResult*` factories from `@checkstack/healthcheck-common`. These factories accept a metadata object whose type is `HealthResultMeta`, so the compiler checks every annotation:

```typescript
import {
  healthResultSchema,
  healthResultNumber,
  healthResultBoolean,
  healthResultString,
} from "@checkstack/healthcheck-common";

const result = healthResultSchema({
  responseTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Response time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
  }),
  successRate: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Success rate",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
  }),
  online: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Online",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
  }),
  lastError: healthResultString({
    // No x-chart-type → no anomaly detection. NonChartMeta variant.
  }).optional(),
});
```

### Reference table

| Key | Type | Required | Default | Purpose |
|---|---|---|---|---|
| `x-anomaly-enabled` | `true` \| `false` | When `x-chart-type` is present | - | `false` opts a chartable field out of detection. |
| `x-anomaly-direction` | `"higher-is-better"` \| `"lower-is-better"` \| `"deviation"` \| `"dominance"` | When `x-anomaly-enabled: true` | - | What counts as anomalous. See [Directions](#directions). |
| `x-anomaly-sensitivity` | `0.5` \| `0.7` \| `1` \| `1.5` \| `2` \| `2.5` \| `3` | No | `1` | Multiplier on the threshold band. Higher = wider band = fewer alerts. Typed as `AnomalySensitivityMultiplier`: only the multipliers of the user-facing sensitivity levels compile (see [Sensitivity levels](#sensitivity-levels)). |
| `x-anomaly-confirmation-window` | `number` | No | `3` | Consecutive runs required before a `suspicious` row escalates to `anomaly`. |
| `x-anomaly-drift-enabled` | `boolean` | No | `true` | Enable trend drift detection on this field. |
| `x-anomaly-drift-threshold` | `number` | No | `2` | Sigma multiplier in the drift trigger `\|slope × n\| > N · σ · sensitivity`. |
| `x-anomaly-min-absolute-delta` | `number` | No | `0` | Practical-significance floor on `\|value − μ\|`. Anomaly only fires when the statistical trigger is exceeded **and** absolute deviation ≥ this floor. Same unit as the field. Plugin authors should set a sensible default for low-baseline metrics (e.g. 50ms for latency). |
| `x-anomaly-min-relative-delta` | `number` | No | `0` | Practical-significance floor on `\|value − μ\| / max(\|μ\|, ε)`, expressed as a fraction. Anomaly only fires when the statistical trigger is exceeded **and** relative deviation ≥ this floor. Useful for high-magnitude metrics where small absolute changes are routine. |

### The type behind it

`HealthResultMeta` is a discriminated union, not a flat interface. The type system rejects ambiguous schemas:

```typescript
type HealthResultMeta =
  | ChartMetaAnomalyNumeric     // x-chart-type + x-anomaly-enabled: true + numeric direction
  | ChartMetaAnomalyCategorical // x-chart-type + x-anomaly-enabled: true + categorical direction
  | ChartMetaAnomalyDisabled   // x-chart-type + x-anomaly-enabled: false
  | NonChartMeta;              // No x-chart-type - anomaly detection N/A
```

> Plugin authors declare `direction` explicitly; it is never inferred from `x-chart-type` or `x-chart-unit`. Missing annotations are a compile error, not a silent default.

### Directions

| Direction | Numeric trigger | Use for |
|---|---|---|
| `higher-is-better` | Value drops below `µ − 3σ · sensitivity` | Success rate, availability, signal strength, throughput |
| `lower-is-better` | Value rises above `µ + 3σ · sensitivity` | Latency, error count, queue depth, CPU usage |
| `deviation` | Value crosses `µ ± 3σ · sensitivity` (either side) | Player count, request rate, traffic - where either direction is meaningful |
| `dominance` | Categorical value differs from the dominant value when baseline dominance ratio exceeds a sensitivity-scaled floor (~0.9) | `boolean`, `text`, `status` fields - alerts on a flip from the stable state |

For `dominance`, the engine tracks the most-common value and the ratio at which it occurs. It only alerts when:

1. The current value differs from the historical dominant value, **and**
2. The historical dominant ratio exceeds the threshold floor (default `0.9`, scaled by sensitivity - see [core/anomaly-common/src/engine/thresholds.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/thresholds.ts)).

This prevents false positives on fields that legitimately alternate between states.

### Default alerting posture

Anomaly detection is opinionated about what alerts **out of the box**. The goal
is a low-noise default: a fresh install should surface only genuine,
statistically-significant, problem-mapping deviations - not a flood of alerts on
every metric that wiggles. A noisy default-enabled metric erodes trust in every
alert, so when in doubt, ship a metric **default-disabled** (still chartable; a
user can opt in per field).

Default **enabled** (`"x-anomaly-enabled": true`) - signals that have a stable,
learnable baseline and map to a real problem:

- Availability / success (`boolean`, `status`) via `dominance`.
- Latency / response / execution time via `lower-is-better`, always guarded by a
  confirmation window (`>= 3`) and both an absolute floor (tens of ms, so fast
  endpoints do not alert on small jitter) and a relative floor (`~0.5`), with a
  sensitivity that errs wider (fewer alerts).
- Saturation expressed as a **percentage or rate** (CPU %, memory %,
  packet-loss %, error/failure rate) via `lower-is-better`/`higher-is-better`
  with a confirmation window and a small absolute floor. Prefer the percentage
  form; if an absolute twin exists (e.g. memory used MB alongside used %), keep
  the percentage enabled and disable the absolute twin, which drifts without
  being a problem.

Default **disabled** (`"x-anomaly-enabled": false`) - high-noise or
un-baselineable classes:

- Informational text / identifiers (status text, banners, command output,
  certificate subject/issuer, raw record values) - no numeric baseline.
- Config echoes and near-constants (probe packet count, CPU core count, total or
  swap-total memory) - a baseline over a constant is meaningless.
- Values that legitimately change a lot run-to-run with no stable baseline and
  no clear good/bad direction (arbitrary query row counts, build counts,
  response/body sizes) - the core alert-fatigue class.
- Deterministic, monotonic values (e.g. certificate days-remaining, which
  decreases by exactly one per day) - these are static-threshold concerns
  enforced by the check's own health logic (a configurable minimum), not
  statistical outliers, so anomaly detection is left off for them.

## Worked examples

### Latency (lower-is-better)

```typescript
responseTimeMs: healthResultNumber({
  "x-chart-type": "line",
  "x-chart-label": "Response time",
  "x-chart-unit": "ms",
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "lower-is-better",
  "x-anomaly-min-absolute-delta": 50,
  "x-anomaly-min-relative-delta": 0.5,
}),
```

A 200ms baseline with 25ms σ produces an upper trigger at `200 + 3 × 25 = 275ms`. Values up to 275ms are considered noise. A spike to 500ms is `suspicious`; if it stays high for 3 consecutive checks, it escalates to `anomaly` and a notification fires.

Drift on the same field detects creep - e.g., baseline mean walking from 200ms → 240ms over a week. Drift triggers when `|slope × sampleCount| > 2 × σ × sensitivity`.

The floor pair `min-absolute-delta: 50` + `min-relative-delta: 0.5` suppresses false positives on low-baseline checks. Example: a 6ms baseline with 1ms σ has a statistical trigger at ~9ms - without floors a routine 20ms blip would fire even though Δ=14ms is not actionable. With the floors, the spike must clear both 50ms absolute *and* 50% relative before alerting; a 6ms → 200ms spike (Δ=194ms, +3233%) still fires.

### Success rate (higher-is-better)

```typescript
successRate: healthResultNumber({
  "x-chart-type": "line",
  "x-chart-label": "Success rate",
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "higher-is-better",
}),
```

Drops below `µ − 3σ` are anomalous; increases (recovery) are not.

### Player count (deviation)

```typescript
playerCount: healthResultNumber({
  "x-chart-type": "line",
  "x-chart-label": "Players Online",
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "deviation",
  "x-anomaly-sensitivity": 1.5,   // looser band - gaming traffic is bursty
}),
```

Both unusual highs (DDoS, surge) and unusual lows (mass disconnect) are interesting. Sensitivity `1.5` widens the band to `µ ± 4.5σ` to suppress weekend/event noise.

### Service status (dominance)

```typescript
serviceStatus: healthResultString({
  "x-chart-type": "status",
  "x-chart-label": "Service Status",
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "dominance",
}),
```

If the field has been `"running"` for 95% of the baseline window, a flip to `"degraded"` fires an anomaly. If the field naturally toggles (e.g., `"idle"` ↔ `"working"` at 60/40), the dominance ratio falls below the threshold and no alert fires.

### A field without a chart

```typescript
debugTrace: healthResultString({
  // No x-chart-type - falls into NonChartMeta variant.
  // Field is recorded but not charted and not subject to anomaly detection.
}).optional(),
```

### Opt a chart field out

```typescript
internalCounter: healthResultNumber({
  "x-chart-type": "line",
  "x-anomaly-enabled": false,    // Charted but never triggers anomalies
}),
```

## Override model

Configuration is field-only. The runtime uses [resolveEffectiveConfig](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/config.ts) to compute the final values for each field.

**Resolution precedence (highest to lowest):**

1. Assignment field override (user - per-system, per-field UI)
2. Template field override (user - template-wide field default in the UI)
3. Schema annotation (plugin developer - `x-anomaly-*` keys on the result schema)
4. Engine fallback constant (`sensitivity 1.0`, `confirmationWindow 3`, `driftEnabled true`, `driftThreshold 2`, floors `0`)

The layers merge **per key**: a system override that sets only `sensitivity` keeps the confirmation window of the template. A field override is keyed by the plain field name (`latencyMs`), by the field path (`collectors.<type>.<field>`) or by the path of one check item (`collectors.<type>#<item id>.<field>`); the more exact key wins.

The only non-field-level settings on `AnomalySettings` are:

| Key | Why it's global | Scope |
|---|---|---|
| `enabled` | Master kill switch for the whole assignment. | Template + assignment |
| `baselineWindow` | One history per system, not per field: a number of hours, days or weeks (`24h`, `7d`, `2w`). | Template + assignment |
| `notify` | One notification preference per assignment, read when a message is due. | Template + assignment |

The analyzer learns from up to 200 runs per assignment, spread evenly over the baseline window. The window cannot reach further back than the raw runs are kept.

There is no global `sensitivity` / `confirmationWindow` / `driftEnabled` / `driftThreshold`. A single global multiplier across heterogeneous fields (ms vs % vs count) is meaningless, and per-field schema defaults already give the plugin author a place to express tuned defaults. If the user needs to adjust a metric, they do it in the field-level UI for that specific field.

### Sensitivity levels

Users and agents set a field's sensitivity as a level, not a number. The stored override (`AnomalyFieldConfig.sensitivity`, version 2 of the settings record) is one of the levels in `ANOMALY_SENSITIVITY_LEVELS` (`@checkstack/anomaly-common`), and the engine turns it into the band multiplier with `sensitivityMultiplier`:

| Level | Multiplier |
|---|---|
| `very-high` | 0.5 |
| `high` | 0.7 |
| `normal` | 1 |
| `reduced` | 1.5 |
| `low` | 2 |
| `very-low` | 2.5 |
| `minimal` | 3 |

The schema still accepts a number on input (an older API call or GitOps file) and snaps it to the nearest level with `sensitivityFromMultiplier`.

The per-field form the editor renders, the AI tools describe and GitOps validates is one definition: `anomalyFieldConfigForm` in `@checkstack/anomaly-common` (built with `field.*` and `defineForm`). The relative change floor uses the custom field kind `anomaly.relative-change`; the anomaly frontend registers a renderer that edits the stored fraction as a percentage.

```ts
import { anomalyFieldConfigForm, sensitivityMultiplier } from "@checkstack/anomaly-common";

const override = anomalyFieldConfigForm.schema.parse({ sensitivity: 2, confirmationWindow: 5 });
// { sensitivity: "low", confirmationWindow: 5 }
sensitivityMultiplier(override.sensitivity ?? "normal"); // 2
```

Plugin authors should pick conservative defaults for `x-anomaly-sensitivity`, `x-anomaly-confirmation-window`, and the floor annotations. Operators can always loosen them per field; aggressive defaults generate alert fatigue.

### Several items of one type

A check can hold several items of the same type, for example two HTTP requests. Each learns its own baseline and opens its own anomalies under the path `collectors.<type>#<item id>.<field>`. An item that is the only one of its type uses `collectors.<type>.<field>`. Settings and mutes stored under the type path apply to every item. `collectorFieldPath`, `sharedFieldPath` and `parseFieldPath` from `@checkstack/anomaly-common` build and read these paths.

## Anomaly lifecycle

### Storage

`anomalies` table ([core/anomaly-backend/src/schema.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-backend/src/schema.ts)) - at most one open row per `(systemId, configurationId, environmentId, fieldPath, kind)`. Spike and drift on the same metric are independent rows, and so are two environments of the same check (see [per-environment scoping](#per-environment-scoping)).

| Column | Description |
|---|---|
| `environmentId` | Environment the anomaly was detected for. `null` = the env-less slice (no environment membership). Part of the row identity - see [per-environment scoping](#per-environment-scoping). |
| `kind` | `"spike"` (inline detector) or `"drift"` (hourly evaluator). |
| `state` | `"suspicious"`, `"anomaly"`, or `"recovered"`. |
| `direction` | `"above"`, `"below"`, or `"changed"`. |
| `baselineValue`, `baselineStdDev` | Snapshot of µ/σ at detection time. |
| `observedValue` | Actual value that triggered (stringified). |
| `deviation` | Sigma distance - for drifts, sigmas of projected change. |
| `suspiciousRunCount` / `confirmationThreshold` | Confirmation-window state. |
| `startedAt` / `confirmedAt` / `recoveredAt` | Lifecycle timestamps. |
| `suppressedAt` / `suppressedValue` / `suppressedBaseline` | Global suppression flag + snapshot (see [global suppression](#global-suppression)). `suppressedAt IS NULL` means not suppressed. |

### States of a spike or drift

```text
   normal ─[value exceeds threshold]─▶ suspicious
                                        │      ▲
                          [N consecutive│      │ [returns
                            confirmations]    │  to normal]
                                        ▼      │
                                     anomaly ──┘   ← suspicious cleared (no notification)
                                        │
                          [returns to normal]
                                        ▼
                                    recovered
                                        │
                          [retention window passes]
                                        ▼
                                     deleted
```

| Transition | Notification | Notes |
|---|---|---|
| `normal → suspicious` | Silent | Transient noise is absorbed without alerting operators. |
| `suspicious → anomaly` | **Confirmed** notification | Fires after the confirmation window is met (default 3 for spikes, 2 for drifts). |
| `suspicious → normal` | Silent | The row is deleted - transient spike absorbed. Emits `ANOMALY_STATE_CHANGED` with `newState: "cleared"` (see below). |
| `anomaly → recovered` | **Recovered** notification | Importance: `info` ("Good news"). Fires on either the baseline-relative path or the self-resolution path (see [self-resolution](#self-resolution-new-normal)). |
| `anomaly → recovered`, detection turned off | **Closed** notification | See [when nothing measures the value](#when-nothing-measures-the-value). |
| `recovered → deleted` | None | Recovered rows stay in the history for 30 days. A row that holds a settled level stays until the level is forgotten. |

A recovered row is history: a new deviation of the same field opens a new row next to it.

"Silent" above means **no operator notification**. Every transition - including
`suspicious → normal` - still drops the router-level anomaly cache and
broadcasts `ANOMALY_STATE_CHANGED`, because a suspicious row is rendered on the
dashboard (the "Suspicious behavior" badge and system signal) and must
disappear the moment it clears. A suspicious row is DELETED rather than moved to
`recovered`, so it has no persisted state left to report; the signal carries the
dedicated `newState: "cleared"` for that case.

> [!IMPORTANT]
> Do not treat `cleared` as `recovered` when deciding whether to alert. A
> `suspicious` row never produced a "confirmed" notification, so clearing it must
> not produce a "recovered" one. The two values are distinct precisely so an
> automation subscribed to `recovered` does not fire for a transient suspicion.

### Confirmation windows

| Detector | Default | Rationale |
|---|---|---|
| Spike (inline, per-check) | **3 consecutive checks** | Three bad readings in a row before paging. |
| Drift (hourly analyzer) | **2 consecutive analyzer runs** | ≥2 hours of sustained trend before paging. Drift runs at analyzer cadence, not check cadence. |

### Cold start

The engine refuses to evaluate a field until the baseline has at least **24 samples** (`MIN_BASELINE_SAMPLES`). Before that, the field shows as "Learning" in the UI and no anomalies can fire. This prevents storms of false positives on freshly-deployed health checks.

### Self-resolution (new normal)

A metric can settle at a *new* level that is the real normal ("broken, then fixed at a clearly different value"). Every fresh sample is then still anomalous against the old baseline. Both detectors therefore also recover without the baseline:

- **Spike** ([detector.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-backend/src/detector.ts)): each healthy sample for a confirmed anomaly is appended to a rolling window stored on the row's `metadata.recentSamples`. Once `STABLE_RESOLUTION_RUN_COUNT` (5) consecutive samples sit inside a relative band of each other (`STABLE_RESOLUTION_RELATIVE_BAND`, 10%), the row self-resolves to `recovered` - even while still anomalous against the old baseline.
- **Drift** ([drift-evaluator.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-backend/src/drift-evaluator.ts)): the slope-based detector keeps reporting drift while the 7-day window straddles both regimes. When the *projected change relative to the new mean* goes flat for `STABLE_DRIFT_RESOLUTION_RUN_COUNT` (2) consecutive analyzer runs (tracked via `metadata.stableDriftRunCount`), the row self-resolves.

The constants live in [engine/self-resolution.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/self-resolution.ts). Recovery against the baseline is checked first. The rolling counters live on the shared `anomalies` row (Postgres), so they survive across whichever pod claims the work.

A self-resolved row remembers what it settled at (`metadata.settledLevel`, or `metadata.settledDrift` for a trend). While the value stays within the reactivation band of that level it opens no new anomaly, even though the baseline still disagrees. Once the value is normal for the baseline, the level is forgotten, and moving back to it later counts as unusual again.

### When nothing measures the value

Some open anomalies would never see another reading. Checkstack ends them itself ([open-anomalies.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-backend/src/open-anomalies.ts)):

- **Detection was turned off** for the field, the system or the check: a suspicion is deleted, a confirmed anomaly recovers. The message says that detection was turned off, not that the metric is back to normal.
- **The check is unassigned or deleted**: its anomalies, their history and their problems are deleted. Deleting a check also deletes its baselines and anomaly settings.
- **The assignment is switched off, or the check left an environment, or the check item was removed**: the open anomalies and their problems are deleted.

This happens right after the change (the settings write, `healthCheckHooks.assignmentChanged`, `coreHooks.resourceDeleted`), and the hourly analyzer repeats it for everything it missed. A paused check keeps its open anomalies. Settings that cannot be read never end an anomaly.

### Global suppression

Operators can **suppress** a confirmed anomaly so it disappears from the active feed until it "changes again". Suppression is **global (per row), not per-user** - distinct from the per-user notification mute in [mutes](#per-field-and-per-system-mute), which only silences notifications while the row stays active.

Suppression is modeled as a **flag layered on top of `state`** (a nullable `suppressedAt`), not a new enum value: the suspicious/anomaly/recovered state machine stays intact and un-suppressing simply reveals the underlying state again. Suppressing snapshots `suppressedValue` (the observed value) and `suppressedBaseline`.

- `suppressAnomaly` / `unsuppressAnomaly` RPCs (they need `anomaly_feed.operate`) set and clear the flag. Both are scoped by `(anomalyId, systemId)` so a caller authorized on one system cannot mutate another system's row, and `suppressAnomaly` only acts on rows already in the `anomaly` state.
- `getAnomalies` takes a `suppression` filter: `"active"` (default, hides suppressed rows), `"suppressed"`, or `"all"`. The dashboard badge and widget use the default, so suppressed rows drop out of the active count.
- **Auto-unsuppress** ("changes again"): the inline detector clears suppression once a fresh observed value moves more than `SUPPRESSION_REACTIVATION_DELTA` (25%) away from `suppressedValue`. A baseline-relative recovery also clears suppression.

Suppression state lives on the shared `anomalies` row, so every horizontally-scaled pod reads the same suppressed/active set.

### Per-environment scoping

When a `(system, configuration)` assignment fans out to multiple environments (see [per-environment health](/checkstack/user-guide/concepts/health-checks/)), each environment runs its own check and its baselines are computed per environment. Anomaly **rows** follow the same split: the open row is keyed on `(systemId, configurationId, environmentId, fieldPath, kind)`, so an anomaly for a check in environment A is a **distinct row** from the same check in environment B. A healthy value in one environment never masks (or merges with) an anomaly in another.

- **Detection.** The inline spike detector receives `environmentId` from the `checkCompleted` hook, and the drift evaluator receives it from the analyzer's per-environment loop. Both locate/create the row with `environmentId = <id>` when present, or `environment_id IS NULL` for the **env-less slice** (a check that opts out of fan-out, or a system with no environments).
- **Reads.** `getAnomalies` accepts an optional `environmentId` filter with the same tristate as `getAnomalyBaselines`: `undefined` returns every environment, `null` returns only the env-less slice, and a string returns that environment's anomalies. Each `AnomalyDto` and each `getActiveSignalAnomalies` row surfaces `environmentId`, so the system-detail widget renders an environment pill and the dashboard signal feed keeps two environments of the same field distinct.
- **Notifications.** When an anomaly is env-scoped, its environment id is appended to the notification collapse key (`anomaly.anomaly.<systemId>.<fieldPath>.<environmentId>`), so two failing environments render as two independent cards instead of collapsing into one. The env-less slice has no environment segment. Mutes stay env-agnostic (per system / per field).

> [!NOTE]
> No unique constraint is placed on the `anomalies` table: multiple rows legitimately share the identity tuple - a `recovered` historical row coexists with a fresh active row. Env is just an additional column on the row, stored in shared Postgres, so every pod reads the same per-`(system, config, env, field, kind)` state.

## Drift detection

Drift is a property of the windowed baseline, not of any single observation. The hourly background analyzer:

1. Computes `mean`, `stdDev`, `trendSlope`, and `dominantValue/Ratio` for each monitored field.
2. Persists baselines to `anomaly_baselines` and updates the cache.
3. Calls [detectDrift](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/drift.ts) on each numeric field with a fresh baseline.

The drift trigger is:

```text
|slope × sampleCount| > driftThreshold × σ × sensitivity
```

Direction filtering:

| Field direction | Counted slope |
|---|---|
| `lower-is-better` | Only positive slope (worsening) |
| `higher-is-better` | Only negative slope (worsening) |
| `deviation` | Either |
| `dominance` | Never (categorical fields don't drift continuously) |

Edge case: when `stdDev === 0` and `slope !== 0`, `deviationSigmas` returns `Infinity` - any movement on a previously-constant metric is by definition outside the noise floor.

To opt a field out of drift detection without affecting spike detection:

```typescript
"x-anomaly-drift-enabled": false,
```

To make drift detection more conservative for a noisy metric:

```typescript
"x-anomaly-drift-threshold": 3,   // Default is 2
```

## Signals

The anomaly plugin broadcasts three signals on the platform signal bus ([core/anomaly-common/src/index.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/index.ts)). Frontend or backend code can subscribe to these for live updates.

| Signal | Payload | When |
|---|---|---|
| `ANOMALY_STATE_CHANGED` | `{ systemId, anomalyId, newState }` | Any anomaly row transitions state. `newState` is `suspicious` / `anomaly` / `recovered` / `cleared` - the last means an unconfirmed suspicious row was deleted, so it has no persisted state (see [states](#states-of-a-spike-or-drift)). |
| `ANOMALY_BASELINE_UPDATED` | `{ systemId, configurationId, fieldPath, mean, stdDev, sampleCount }` | The hourly analyzer has recomputed a baseline. |
| `ANOMALY_TREND_DETECTED` | `{ systemId, anomalyId, fieldPath }` | A drift row transitioned to confirmed `anomaly`. |

The dashboard feed and chart range bands subscribe to these to update without a page reload.

## Notifications

Anomalies notify through the problems engine. The detectors report each confirm and recover edge to the `anomaly.metric-anomaly` problem kind ([core/anomaly-common/src/problems.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/problems.ts)), keyed by system, environment, configuration, field and anomaly kind (`spike` or `drift`). The plugin registers that kind with a `notify` callback ([core/anomaly-backend/src/problems.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-backend/src/problems.ts)), so the problems engine decides when to send an alert (open, recovered, flapping, still open) and the callback only builds the message. Plugin authors don't need to wire anything. See [Problems](/checkstack/developer-guide/backend/problems/) for the engine.

| Edge reported | Problem condition |
|---|---|
| `confirmed` (spike) | `bad` (opens the problem) |
| `drift_confirmed` | `bad` |
| `recovered` | `clear` (recovers the problem) |
| `drift_recovered` | `clear` |
| `unwatched` (detection turned off) | `clear` |

Suppressing a confirmed anomaly also clears its problem, and un-suppressing opens it again. The alert sent for an open, flapping or still-open problem has importance `warning`; the recovery alert has importance `info`.

### Follow model

Anomaly notifications use their own alert type, `anomaly.anomalies`, about the system (`catalog.system`). Users who follow the system (or one of its groups, or everything) for anomaly detection receive them, so a user can opt out of anomaly noise without losing incident or health alerts for the same system. See [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/).

### Per-field and per-system mute

The `anomaly_notification_mutes` table holds user-scoped mutes. A row's existence means that user has muted notifications for that `(systemId, fieldPath)` pair. An empty `fieldPath` represents a system-wide mute, and a type path covers every item of that type. The dispatcher reads the muted users from this table and passes them as `excludeUserIds` to `notifyFollowers`, so the follow engine never delivers to them.

The anomaly list on each system page's **Anomalies** tab exposes a bell icon on every anomaly row (per-field mute) plus a `Mute all` toggle in the card header (per-system mute). The system's Follow menu shows the same mutes while the Anomaly detection alert type is on, contributed through `FollowDetailsSlot` (`AnomalyFieldMuteList`). Mutes are user-scoped, persist across sessions and stay when you unfollow.

> [!NOTE]
> A mute only silences notifications - the anomaly row stays active and visible. To hide a row from the active feed entirely, use [global suppression](#global-suppression) (the eye-off icon on a confirmed anomaly row), which is per-row rather than per-user.

## Caching

The inline detector reads baselines from the `CacheProvider` first; cache misses fall back to the database (and warm the cache). Keys are namespaced under the anomaly plugin id (see [Cache System](/checkstack/developer-guide/backend/cache-system/)) and shaped as:

```text
baseline:${configurationId}:${systemId}:${environmentId ?? "<none>"}:${fieldPath}
```

The env segment keeps per-environment baselines from shadowing each other; the env-less slice uses the literal `<none>`. Baselines are written with a 24-hour TTL by the analyzer. The next hourly tick refreshes them. Plugin authors do not normally need to touch this - the cache is internal to `core/anomaly-backend`.

## Troubleshooting

### "I'm getting too many false positives on a noisy metric"

1. **Widen the band.** Raise the multiplier `x-anomaly-sensitivity` from `1` to `1.5` or `2`. A higher number means fewer alerts.
2. **Use `deviation` direction only when truly two-sided.** A field that should only fire on increases must use `"lower-is-better"` (or vice versa).
3. **Increase the confirmation window.** `"x-anomaly-confirmation-window": 5` requires five consecutive bad checks before paging.
4. **Review the baseline window in the assignment UI.** Operators can extend the window from 7d (default) to 14d for fields with weekly seasonality.

### "Tiny absolute changes on a low-baseline metric keep alerting"

A 6 ms latency baseline with 1 ms σ has a statistical trigger at ~9 ms - even a routine 20 ms blip crosses 11 σ and fires. Statistical significance ≠ operational significance. Set a practical-significance floor:

```typescript
responseTimeMs: healthResultNumber({
  "x-chart-type": "line",
  "x-chart-unit": "ms",
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "lower-is-better",
  "x-anomaly-min-absolute-delta": 50,    // ignore Δ < 50 ms
  "x-anomaly-min-relative-delta": 0.5,   // and Δ < 50%
}),
```

Both floors must clear in addition to the statistical trigger. Defaults of `0` mean disabled. The shipped per-run schemas in built-in plugins set sensible defaults - `50 ms` + `50%` for ms-unit fields, `5` percentage points for `%`-unit fields, `1` count + `25%` for counters, `1` GB + `5%` for disk, `50` MB + `10%` for memory - but operators can override per-system or per-field via the UI.

### "Big proportional changes on a high-magnitude metric never alert"

The opposite problem: if a `2000ms` baseline has a `min-absolute-delta` of `50ms` set somewhere, a 2.5% bump (50ms) crosses it routinely. For high-magnitude metrics, prefer the relative floor over absolute, or raise the absolute floor in an assignment-level override.

### "I made a change to a strategy and now nothing alerts"

The baseline cache key includes `configurationId`. Schema-shape changes that alter the field path (e.g., renaming `latencyMs` → `responseTimeMs`) invalidate baselines for that field. Wait one analyzer cycle (1 hour) for fresh baselines, plus the cold-start window (24 samples).

### "A `dominance` field never alerts even though the value flipped"

The dominant ratio in the baseline is below the required floor (~0.9). A field that bounces between two values 60/40 will never alert because neither state is dominant. If you genuinely care about transitions on a bouncy field, model it as two booleans (one per state) instead.

### "I want to disable anomaly detection for a chartable field"

```typescript
internalCounter: healthResultNumber({
  "x-chart-type": "line",
  "x-anomaly-enabled": false,
}),
```

The field is still charted; it simply skips all anomaly evaluation.

### "I want to disable drift detection but keep spike detection"

```typescript
errorCount: healthResultNumber({
  "x-chart-type": "line",
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "lower-is-better",
  "x-anomaly-drift-enabled": false,
}),
```

## Test it with the pure engine

The statistical core lives in `core/anomaly-common` and has zero database/cache dependencies. Plugin authors writing tests against anomaly-aware code can call the pure functions directly:

| Function | File | Purpose |
|---|---|---|
| `computeMean` / `computeStdDev` | [engine/baseline.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/baseline.ts) | Aggregate statistics. |
| `computeLinearRegressionSlope` | [engine/baseline.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/baseline.ts) | Slope used by drift evaluator. |
| `computeDominance` | [engine/baseline.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/baseline.ts) | Mode + ratio for categorical fields. |
| `computeThresholds` / `isAnomalous` | [engine/thresholds.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/thresholds.ts) | Spike trigger math. |
| `isCategoricalAnomalous` | [engine/thresholds.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/thresholds.ts) | Dominance trigger math. |
| `detectDrift` | [engine/drift.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/drift.ts) | Drift trigger math. |
| `resolveEffectiveConfig` | [engine/config.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/config.ts) | Three-layer override resolution. |
| `hasSettledAtNewLevel` / `appendRecentSample` | [engine/self-resolution.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/self-resolution.ts) | Spike self-resolution: rolling window + tight-band test. |
| `isDriftFlatRelative` | [engine/self-resolution.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/self-resolution.ts) | Drift self-resolution: flat-relative-slope test. |
| `hasChangedSinceSuppression` | [engine/self-resolution.ts](https://github.com/enyineer/checkstack/blob/main/core/anomaly-common/src/engine/self-resolution.ts) | Auto-unsuppress: relative-move test. |

These are deterministic, side-effect-free functions - ideal for unit tests.

## Related pages

- [Cache System](/checkstack/developer-guide/backend/cache-system/) - provider abstraction the anomaly plugin uses for hot baselines.
- [Health Check Strategies](/checkstack/developer-guide/backend/healthchecks/strategies/) - where you author the result schemas that carry `x-anomaly-*` metadata.
- [Collector Plugin Development](/checkstack/developer-guide/backend/healthchecks/collectors/) - collectors also expose `result.schema` and participate in anomaly detection.
- [Health Check Custom Charts](/checkstack/developer-guide/frontend/healthcheck-charts/) - `x-chart-type` reference (the prerequisite for anomaly fields).
- [Signals](/checkstack/developer-guide/backend/signals/) - pattern for subscribing to `ANOMALY_*` events.
