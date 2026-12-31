---
title: "Retention and limits"
description: "How long Checkstack keeps health check data and automation runs, what you can tune, and the hardcoded platform limits you cannot exceed."
---

Checkstack stores health check runs at three resolution tiers and rolls them up automatically. This page tells you what the defaults are, what you can change from the UI, and the platform-wide ceilings you cannot exceed.

If you are a developer adding a new strategy, see [Health check data management](/checkstack/developer-guide/backend/healthchecks/data-management/) for the internals.

## Health check storage tiers

Every health check run is written to one of three tables, with older data rolling up automatically:

| Tier | Backing table | Default retention | What it stores |
|------|---------------|-------------------|----------------|
| Raw | `health_check_runs` | 7 days | The full per-run payload (status, latency, strategy-specific result JSON) - the most detailed view. |
| Hourly | `health_check_aggregates` (bucket `hourly`) | 30 days | One row per check per hour with aggregated metrics (run counts, success rate, latency p95) plus the strategy's compact `aggregatedResult`. |
| Daily | `health_check_aggregates` (bucket `daily`) | 365 days | One row per check per day with the same metric set but no strategy-specific payload. |

Charts in the UI re-aggregate across tiers automatically when you zoom out, so the same view works for "the last hour" and "the last year".

## Per-system retention overrides

You can override the defaults per check assignment from the health-check editor. The override is stored alongside the assignment and validated against this schema:

```ts
const RetentionConfigSchema = z.object({
  rawRetentionDays: z.number().int().min(1).max(30).default(7),
  hourlyRetentionDays: z.number().int().min(7).max(90).default(30),
  dailyRetentionDays: z.number().int().min(30).max(1095).default(365),
});
```

| Setting | Min | Max | Default |
|---------|-----|-----|---------|
| `rawRetentionDays` | 1 | 30 | 7 |
| `hourlyRetentionDays` | 7 | 90 | 30 |
| `dailyRetentionDays` | 30 | 1095 (3 years) | 365 |

> [!IMPORTANT]
> The three values must strictly increase: `rawRetentionDays < hourlyRetentionDays < dailyRetentionDays`. Saving a configuration that violates this returns a `BAD_REQUEST`.

To reset an override back to the defaults, clear the retention block on the assignment (the RPC accepts `null`).

## Automation run retention

Checkstack deletes finished automation runs, together with their steps and the results they created, once they are older than the run retention. Configure it on **Settings > Organization > Automation settings** (it needs the *Manage automation settings* capability, which admins hold):

| Setting | Min | Max | Default |
|---------|-----|-----|---------|
| Delete old runs (`enabled`) | - | - | on |
| Retention days (`retentionDays`) | 1 | 3650 | 90 |

A daily job applies it on one instance of the cluster. It never deletes:

- a run that is still pending, running or waiting (for example on a delay or a wait step);
- a run that holds the newest artifact an automation produced for a context (a system, an incident, a Jira issue). A later run for the same context reads that artifact, so a "close the incident when the issue closes" automation keeps working however long the issue stays open;
- a run that holds the newest open artifact of a type for a key (what the artifact is about, usually a system), so a **Find a result** step still finds it;
- a run that holds an open artifact that closes on its own, such as an incident or a maintenance window artifact. It is kept until the incident is resolved or the window ends, then the retention applies as usual.

The assistant and API clients read and change the setting with `automation.getRunRetentionSettings` and `automation.setRunRetentionSettings`:

```json
{ "enabled": true, "retentionDays": 30 }
```

## Phone call history

Finished phone calls (the number, the keys pressed and the timeline) are deleted after 90 days. Change the time under **Settings > Organization > Voice calls > Call history** (7 to 3650 days), or with `voice.setCallRetentionSettings`. Calls that have not ended are never deleted, and the timeline of an on-call alert is kept separately.

```ts
await voice.setCallRetentionSettings({ retentionDays: 90 });
```

## Script health check limits

The Script plugin (shell scripts and inline TypeScript/JS run on the satellite) enforces a hardcoded execution-time ceiling per run:

| Field | Min | Max | Default |
|-------|-----|-----|---------|
| `timeout` (ms) | 100 | 300 000 (5 minutes) | 30 000 (30 seconds) |

The timeout applies to both shell and inline collectors. The platform kills the spawned subprocess when the timeout fires and records `timedOut: true` on the run. For more detail on the script plugin model see [Script health checks](/checkstack/user-guide/reference/script-health-checks/).

## Plugin install limits

Plugin tarballs uploaded on **Settings > Platform > Plugins > Install plugin** (or fetched from npm/GitHub) are size-capped:

| Limit | Value |
|-------|-------|
| Max plugin tarball size | 50 MB |

Uploads above this limit are rejected with HTTP 413 before any DB write. The same cap applies to the npm and GitHub installers.

## What you cannot change

The following ceilings are hardcoded in the platform and there is no env var or UI knob for them. Most of them exist to keep a single bad input from running the platform out of memory.

| Limit | Value | Where it lives |
|-------|-------|----------------|
| Max plugin tarball size | 50 MB | `MAX_TARBALL_SIZE_BYTES` in `core/backend` |
| Script timeout ceiling | 5 minutes | `executeConfigSchemaV2` in the script plugin |
| Daily retention ceiling | 1095 days | `RetentionConfigSchema` |
| Health check probe wait timeout | 30 s | `READY_WAIT_TIMEOUT_MS` for the boot gate on `/.checkstack/ready` |

## What you can tune at deploy time

| Setting | Where to change it |
|---------|--------------------|
| Logging verbosity | `LOG_LEVEL` env var (see [Configuration reference](/checkstack/user-guide/reference/configuration/)) |
| Queue backend (in-memory vs BullMQ) | **Settings > Platform > Queue and cache** (`/settings/queue-and-cache`) |
| Cache backend | **Settings > Platform > Queue and cache** (`/settings/queue-and-cache/cache`) |
| Sign-in strategies | **Settings > Organization > Sign-in** (`/settings/sign-in/strategies`) |
| Per-check schedule cadence | Health check editor per assignment |
| Per-check retention | Health check editor per assignment (see above) |

## Where to go next

- [Health check data management](/checkstack/developer-guide/backend/healthchecks/data-management/) for the aggregation pipeline internals.
- [Script health checks](/checkstack/user-guide/reference/script-health-checks/) for the script timeout in context.
- [Configuration reference](/checkstack/user-guide/reference/configuration/) for the env vars governing the surrounding services.
