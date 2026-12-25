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
| `paused` | two bars, uncolored | Paused |

Each kind has a distinct shape, so a status never depends on color alone.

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

## One status per system

A system has exactly one status, and every surface shows the same one: the Systems list (status column and its worst-first order), the system page header and its per-environment subline, Home, the sidebar badge, the dependency map, the favicon, the wall and the `system.issues` AI tool.

The status is the worst of two inputs:

1. **The issue verdict**: the worst status across the system's triage issues, which covers failing checks, missed SLOs, open major and critical incidents, anomalies, dependency problems, stream alerts and an active maintenance. A **minor** incident is neutral (informational): it has no status, so it never turns a system down or degraded. A missed SLO is `degraded`, never `down`: it looks back over days, so the system may be fine right now. Only something that is broken now (a failing check or an incident) makes a system `down`. Every status here is for signed-in people: a public status page leaves out internal kinds such as a missed SLO, see [One status rule](/checkstack/developer-guide/architecture/status-pages/#one-status-rule-public-and-signed-in).
2. **The measured health**: what the system's checks report, or `nodata` when it has none.

A dependency problem counts by its "On failure" setting: "stops working" and "works worse" both make the system degraded, and "only for information" does not change it. Only its own checks or an incident make it `down`.

> [!IMPORTANT]
> Read verdicts with `verdictsFromGroups`, never with `groups.map(...)`. When one `triage.getIssues` answer holds both a system and the system that causes its problem, the affected one has no group of its own. It is listed in the cause's `downstream`, with its own status, and `verdictsFromGroups` includes it.

`nodata` only wins when nothing else is known. A system with passing checks and an open major incident is `down`. A system with healthy checks and only a minor incident is `up`. A system with no checks and no issues is `nodata`, never a false `up`.

```ts
import { resolveSystemStatus, resolveEnvironmentStatus } from "@checkstack/triage-common";

resolveSystemStatus({ issueStatus: "down", healthStatus: "up" }); // "down"
resolveSystemStatus({ issueStatus: null, healthStatus: "up" }); // "up"
resolveSystemStatus({ issueStatus: null, healthStatus: "nodata" }); // "nodata"

// An environment-less issue applies to every environment.
resolveEnvironmentStatus({
  environmentId: "prod",
  healthStatus: "up",
  issues: [{ environmentId: null, status: "down" }],
}); // "down"
```

`resolveSystemStatus` lives in `@checkstack/triage-common`, the platform package that owns the issue verdict, and every consumer resolves through it:

| Surface | Where it resolves |
|---|---|
| Systems list | `buildSystemsTableRows` combines the batched `triage.getIssues` verdicts with the bulk health filler (`CatalogBrowseHealthSlot`), so the status column and the worst-first sort agree with Home. The health filter and group rollups use `overlayVerdicts`. Both inputs are read for the selected environment (`getIssues({ environmentId })` and `getBulkSystemHealthStatus({ environmentId })`), so an environment-scoped view never mixes slices. |
| Systems list, Signals column | The health badge (`SystemHealthBadge`) receives the row's resolved status through `SystemStateBadgesSlot` (`resolvedStatus`) and shows it (Down or Degraded; Up and No data show no badge), so it never contradicts the Status column. No per-row query. |
| System page header | `resolveBannerStatus` (triage verdict plus the hub's rollup). |
| System page facts and preview drawer | `buildOutageBanner` names the reason. When no check of the system itself fails, the "Reason" fact is the dependency that is down ("payments-service is down"). |
| Dependency map: box, minimap and List view | `resolveUpstreamStatus`, the same function as the "Depends on" rail. The verdict already counts a failing dependency, so the map does not combine it again. |
| Sidebar: starred and recent systems | `navDecoratorModel`. |
| Environment subline | `catalog.getSystemSituation` folds the triage issues into each environment (`resolveEnvironmentStatus`), so "production down" never contradicts the header. |
| Wall tiles | `buildWallSnapshot` (the verdict, else the strip's measured health). |
| Home, sidebar badge, favicon | The triage group status and `worstStatus` of the visible groups. |
| System page rail: "Depends on" | `resolveUpstreamStatus` (`dependency-frontend`): one batched `triage.getIssues` for all upstream systems plus the bulk check health. |
| System page rail: "Used by" | The hub already resolves it: `catalog.getSystemSituation` overlays each downstream system's triage verdict (read as the caller) on its check health in `reach.downstream[].status` (`overlayStatusVerdicts`, in catalog-backend), so the rail, AI and MCP consumers see the same status. The frontend renders it as is. |
| Dashboards "Health status" panel, in the app and on the wall | The panel's rolled-up "System" row: `buildHealthStatusFrame({ verdict, verdictReason })` (`healthcheck-common`), fed by `useHealthStatusData` in the app and by `healthStatusSnapshotReader` on the wall. The row's detail names the cause: when the triage verdict made the status it is the top issue (`verdictReason`: "Open incident: Checkout outage (+1 more)"; the wall shows only the kind, "Open incident", because it is anonymous), otherwise a health override ("Forced by ..."). On the wall the verdict is read as the link's creator (`readIssues`), so it is narrowed to the triage sources the creator may read. |

Per-signal widgets stay per-signal on purpose: the Checks card on a system page counts checks ("2 of 2 checks up"). It describes one input; the status is the verdict. (The health badge in the Systems list Signals column is not per-signal: it shows the row's resolved status. On other surfaces that mount the same badge slot without a resolved status, it reports checks.) The same holds for the per-check rows of the dashboards "Health status" panel: only its "System" row is the resolved status.

## Per-domain mappers

Each domain maps its own vocabulary onto the model in its `*-common` package (a `status-kind.ts` next to its schemas), so the backend (`system.issues`) and the frontend agree. The tables are typed against the domain enum: adding an enum value fails to compile until it is mapped.

| Package | Mapper | Notes |
|---|---|---|
| `healthcheck-common` | `healthStatusToKind({ status, paused? })` | `unhealthy` is `down`, `unknown` is `nodata`, a paused check is `paused`. |
| `status-page-common` | `publicStatusToKind({ status })` | `partial_outage` and `major_outage` are both `down`. A public page tells them apart with a sign and a word of their own (`PublicStatusGlyph`, `PUBLIC_STATUS_WORD` in the public kit). |
| `incident-common` | `incidentSeverityToKind`, `incidentSeverityLabel` | A minor incident is neutral and labeled "Informational" (the stored value stays `minor`); lifecycle words (`INCIDENT_STATUS_LABELS`) are always neutral. |
| `maintenance-common` | `maintenanceStatusToKind` | Only `in_progress` is `maintenance`. |
| `slo-common` | `sloTierToKind({ tier, hasData? })` | Breaching is `down`, at risk and degraded are `degraded`. Only for the SLO's own pages; on its system, on Home and in a dashboard a missed SLO is `degraded`. |
| `logstream-common` | `logEventToKind`, `logSeverityToKind` | A log error spike is `degraded`, silence is `nodata`. |
| `metricstream-common` | `metricEventToKind` | `scrape_failing` is `down`. |
| `dashboards-common` | `dashboardStatusToKind({ status })` | For `status` table columns. |

Anomaly, dependency, trace, telemetry span, automation, GitOps, satellite, queue, integration, notification, script package, plugin install and announcement vocabularies have mappers in their own `*-common` packages too.

`SystemSignal` (the per-system signals shown on the dashboard and returned by the `system.issues` AI tool) carries an optional `status` field set by every built-in contributor, so maintenance, no data and paused survive aggregation. Older contributors without it fall back through `signalStatusKind` (`error` is `down`, `warn` is `degraded`, `info` is neutral).

## Values that stay neutral

Some values describe a kind or a lifecycle step, not good or bad. They render as plain words in the neutral kind (muted text, no glyph), never as a tinted or ad-hoc gray, and they go through the status model so the rule has one home:

| Value | Where | How it is neutral |
|---|---|---|
| Plugin `runtime` and `core` | Installed plugins | `StatusBadge status="neutral"` (a kind of origin, not a health state). |
| Queue job `scheduled`, `pending`, `waiting`, `delayed` and `active` | Queue health tiles and job list | `jobStateToKind` returns `neutral`; only `completed` is `up` and `failed` is `down`. |
| Script package audit `moderate` and `low` | Script packages audit summary | `auditSeverityToKind` returns `neutral`; `critical` and `high` carry status. |
| Announcement `scheduled` and `expired` | Announcements stat strip and list | `statusToKind` returns `neutral`; `active` is `up` and `inactive` is `paused`. The row's lifecycle badge is always neutral. |
| Announcement severity `info` | Announcements | `announcementSeverityToKind` returns `neutral`, never blue. |
| `info` signals and tones | Dashboard signals, informational pills | `signalStatusKind` maps `info` to `neutral`; `StatusBadge` takes a `StatusOrNeutral` `status`, so an informational pill is `status="neutral"`. |
| Incident `monitoring` (all lifecycle steps) | Incident views and the public status timeline | Lifecycle words are always `neutral`; the public timeline maps `monitoring` to `neutral`, so its dot and label use the neutral kind styles. |

```ts
import { jobStateToKind } from "@checkstack/queue-common";

jobStateToKind({ state: "pending" }); // "neutral"
jobStateToKind({ state: "failed" }); // "down"
```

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
| `StatusBadge` | Glyph plus word in the AA text color, with no tinted background. `status` is a `StatusOrNeutral`; `neutral` renders the word alone. |
| `OnOffBadge` | "On" or "Off" for a thing that can be switched on: a sign-in method, a channel, a token. Never green, because a thing that is on can be broken. |
| `NoValue` | The place of a value that is not there: a word ("Never", "Nobody"), else a muted hyphen that a screen reader reads as "None". |
| `HeartbeatStrip` | One tick per time bucket; status is tick HEIGHT (up short, degraded mid, down full, maintenance full and hatched, no data a 1px dot). Buckets that do not fit are merged, the worst status wins. Carries an aria summary such as "24 h: 92 up, 3 degraded, 1 down". |
| `SloScale` / `GraduatedScale` | A flat graduated ruler with a bar in the status color, never the accent. |
| `CountPill` | A square mono count: a red outlined "1 failing" when there are problems (`problemWord` changes the word), a muted total otherwise. |
| `SystemChip` | Glyph, mono system name and a muted environment tag. |
| `KpiValue` | A big mono number with a muted unit; colored only together with a glyph. |
| `FreshnessIndicator` | "Live · updated 8 min ago" / "Paused at 2:22 PM" with a static mode square, re-rendered on the shared `useNow` ticker. |

`statusKindStyles` exposes the `text`, `fill` and `border` classes per kind for custom layouts. `text` is the `-text` token variant (words, at least 4.5:1 on `background`, `card`, `surface` and `surface-inset`); `fill` and `border` use the base token (glyphs, ticks and bars, at least 3:1).

### Contrast of the status tokens

Light-mode `degraded` and `maintenance` keep the brief's hues for glyphs, fills and ticks, but those values are too light to read as words. Every kind therefore has a darker `--status-<kind>-text` variant (`text-status-<kind>-text`). In dark mode the text value equals the base where the base already passes. Use the base token only for shapes, never for a word, a count or a KPI value.

`border-strong` reaches 3:1 on every surface in both modes, so it can bound a control. The unit test `core/ui/src/themes.contrast.test.ts` parses `themes.css` and fails when any status text token drops below 4.5:1, or `border-strong` below 3:1, on any surface token in either mode.

```tsx
import { HeartbeatStrip, SloScale } from "@checkstack/ui";

<HeartbeatStrip buckets={buckets} ariaLabel="24 h" axis="auto" />
<SloScale remainingPercent={budget.remainingPercent} status={sloTierToKind({ tier })} />
```

## Rules

- Show a status as glyph plus word wherever a word fits; a glyph alone needs a `label`.
- Take the word from `STATUS_WORD` in `@checkstack/common` (Up, Degraded, Down, Maintenance, No data, Paused), also in counts ("21 up") and filter labels. That is the word for a STATE (a system, a check right now).
- Name ONE RUN (an event) with `RESULT_VERDICT_WORD` (Passed, Degraded, Failed, Could not complete, Rule error), on every page that lists or opens runs. In the health-check frontend, `checkStatusWord` and `runStatusWord` map a stored `healthy` / `degraded` / `unhealthy` onto the right one.
- `scripts/status-glossary.test.ts` fails on a hand-written "Healthy" / "Unhealthy" word in any frontend, `*-common` package, `healthcheck-backend` or `@checkstack/ui`.
- Never let an incident improve a system: a check folds into an incident only when the incident is at least as bad, and every surface combines the triage verdict with the measured check health through `resolveSystemStatus`.
- Give hue to at most one dimension per row (usually urgency); state lifecycle in neutral words.
- Never tint a background or draw a colored left stripe to signal status.
- None of these components animate, so they need no low-power fallback.
