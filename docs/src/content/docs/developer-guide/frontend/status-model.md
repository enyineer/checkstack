---
title: "Status model and glyphs"
description: "The shared StatusKind vocabulary, worst-status ranking, per-domain mappers and the Porcelain status glyphs, badges, heartbeat strips and scales."
---

Every status in Checkstack, whether a system's health, an SLO, an incident severity or a log spike, is shown through one shared vocabulary and one set of glyphs. This page describes the model in `@checkstack/common`, the mappers each domain owns, and the `@checkstack/ui` components that render a status.

## The status kinds

```ts
import { statusKindSchema, type StatusKind } from "@checkstack/common";

// "up" | "degraded" | "down" | "maintenance" | "nodata" | "paused"
type Kind = StatusKind;
```

A seventh value, `neutral` (`StatusOrNeutral`), marks a value that carries no status at all, such as an incident's lifecycle ("Investigating") or a scheduled maintenance. Neutral values render as words without a glyph.

| Kind | Glyph | Word |
|---|---|---|
| `up` | filled square | Up |
| `degraded` | outlined square, lower half filled | Degraded |
| `down` | diamond | Down |
| `maintenance` | hatched square | Maintenance |
| `nodata` | dashed outline | No data |
| `paused` | two bars, uncoloured | Paused |

Each kind has a distinct shape, so a status never depends on colour alone.

## Worst status

`worstStatus` reduces any set of statuses to the most severe one, ranked `down` > `degraded` > `nodata` > `maintenance` > `paused` > `up`. Neutral and missing values are ignored, and an empty set returns `undefined`.

```ts
import { worstStatus, compareStatusWorstFirst, isProblemStatus } from "@checkstack/common";

worstStatus({ statuses: ["up", "degraded", "maintenance"] }); // "degraded"
worstStatus({ statuses: [] }); // undefined

rows.sort((a, b) => compareStatusWorstFirst({ a: a.status, b: b.status }));
isProblemStatus("nodata"); // true (down, degraded and nodata need attention)
```

`STATUS_WORD` holds the default word per kind, and `statusKindOrUndefined` narrows a `StatusOrNeutral` to a `StatusKind`.

## Per-domain mappers

Each domain maps its own vocabulary onto the model in its `*-common` package (a `status-kind.ts` next to its schemas), so the backend (`system.issues`) and the frontend agree. The tables are typed against the domain enum: adding an enum value fails to compile until it is mapped.

| Package | Mapper | Notes |
|---|---|---|
| `healthcheck-common` | `healthStatusToKind({ status, paused? })` | `unhealthy` is `down`, `unknown` is `nodata`, a paused check is `paused`. |
| `status-page-common` | `publicStatusToKind({ status })` | `partial_outage` is `degraded`, `major_outage` is `down`. |
| `incident-common` | `incidentSeverityToKind`, `incidentStatusToKind`, `incidentHealthOverrideToKind` | A minor incident is neutral; lifecycle is always neutral. |
| `maintenance-common` | `maintenanceStatusToKind` | Only `in_progress` is `maintenance`. |
| `slo-common` | `sloTierToKind({ tier, hasData? })` | Breaching is `down`, at risk and degraded are `degraded`. |
| `logstream-common` | `logEventToKind`, `logSeverityToKind` | A log error spike is `degraded`, silence is `nodata`. |
| `metricstream-common` | `metricEventToKind` | `scrape_failing` is `down`. |
| `dashboards-common` | `dashboardStatusToKind({ status })` | For `status` table columns. |

Anomaly, dependency, trace, telemetry span, automation, GitOps, satellite, queue, integration, notification, script package, plugin install and announcement vocabularies have mappers in their own `*-common` packages too.

`SystemSignal` (the per-system signals shown on the dashboard and returned by the `system.issues` AI tool) carries an optional `status` field set by every built-in contributor, so maintenance, no data and paused survive aggregation. Older contributors without it fall back through `signalStatusKind` (`error` is `down`, `warn` is `degraded`, `info` is neutral).

## Rendering a status

```tsx
import { StatusBadge, StatusGlyph } from "@checkstack/ui";
import { healthStatusToKind } from "@checkstack/healthcheck-common";

<StatusBadge status={healthStatusToKind({ status: run.status })} />
<StatusBadge status="down" label="Error" size="sm" />
<StatusGlyph status="maintenance" size={12} label="Under maintenance" />
```

| Component | Use |
|---|---|
| `StatusGlyph` | The shape alone. Decorative (`aria-hidden`) unless you pass `label`. `statusGlyphSvg` renders it as an SVG string for non-React targets. |
| `StatusBadge` | Glyph plus word in the AA text colour, with no tinted background. `neutral` renders the word only. |
| `StatusPill` | Legacy tone API (`ok`, `warn`, `down`, `unknown`, `info`) rendered as glyph plus word. |
| `StatusIconChip` | Deprecated icon-only chip with no in-repo consumers. The system state badge fillers render `StatusBadge` (use `systemBadgeOrderClass` from `@checkstack/catalog-common` to keep the most urgent badge leftmost). |
| `HeartbeatStrip` | One tick per time bucket; status is tick HEIGHT (up short, degraded mid, down full, maintenance full and hatched, no data a 1px dot). Carries an aria summary such as "24 h: 92 up, 3 degraded, 1 down". |
| `SloScale` / `GraduatedScale` | A flat graduated ruler with a bar in the status colour, never the accent. |
| `CountPill` | A square mono count: a red outlined "1/4" when there are problems, a muted total otherwise. |
| `SystemChip` | Glyph, mono system name and a muted environment tag. |
| `KpiValue` | A big mono number with a muted unit; coloured only together with a glyph. |
| `FreshnessIndicator` | "Live · updated 8s ago" / "Paused at 14:22" with a static mode square, re-rendered on the shared `useNow` ticker. |

`statusKindStyles` exposes the `text`, `fill` and `border` classes per kind for custom layouts.

```tsx
import { HeartbeatStrip, SloScale } from "@checkstack/ui";

<HeartbeatStrip buckets={buckets} ariaLabel="24 h" axis="auto" />
<SloScale remainingPercent={budget.remainingPercent} status={sloTierToKind({ tier })} />
```

## Rules

- Show a status as glyph plus word wherever a word fits; a glyph alone needs a `label`.
- Give hue to at most one dimension per row (usually urgency); state lifecycle in neutral words.
- Never tint a background or draw a coloured left stripe to signal status.
- None of these components animate, so they need no low-power fallback.
