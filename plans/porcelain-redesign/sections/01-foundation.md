> [!NOTE]
> Section of the Porcelain redesign plan. Where it disagrees with [PLAN.md](../PLAN.md) section 2 (binding decisions and maintainer answers), PLAN.md wins. Notably: no user-facing toggle, flat URLs, no tree test.

# 01 - Visual foundation and shared UI kit (Porcelain)

Scope: theme tokens, Tailwind preset, density, fonts, dark mode, theme-frontend toggles, low-power mode,
removal of the "aurora" visual layer, the `@checkstack/ui` component inventory, the new shared
status/metric primitives, the status vocabulary mapping, the app mark + live favicon, chart colours,
and accessibility (contrast + focus).

All paths are relative to the worktree root. Counts come from a grep over `core/` and `plugins/`
(`*.ts`, `*.tsx`, `*.css`, excluding `node_modules`, `dist`, `.tsbuild`, `generated`). `plugins/` has
no `*-frontend` packages, so every visual hit outside `core/backend-api` and two notification
backends is in `core/*`. Full per-file lists are in the Appendix.

---

## 1. Current state

### 1.1 Tokens (`core/ui/src/themes.css`, 349 lines)

- Shadcn-style HSL triples (`--x: H S% L%`) consumed as `hsl(var(--x))` so Tailwind can apply alpha
  (`bg-primary/90`). `core/ui/src/themes.css:3-162` (light, `:root`) and `:164-262` (`.dark`).
- Brand is violet: `--primary: 262 83% 58%` (`themes.css:11`), `--ring` same violet (`:46`),
  `--chart-1` same violet (`:49`); dark `--primary: 263 70% 65%` (`:169`), `--ring` (`:203`).
- `--accent` is NOT a brand colour, it is the shadcn neutral hover tint `240 5% 96%` (`:19`, dark
  `:177`). Used by `hover:bg-accent` in Button `outline`/`ghost` and 94 hits / 38 files.
- Two parallel status palettes:
  - legacy `--success` / `--warning` / `--info` / `--destructive` (`:55-68`), 399 hits / 125 files
    (`(bg|text|border|ring|fill|stroke)-(success|warning|info|destructive)`);
  - "colorblind-safe triad" `--status-ok|warn|down|unknown|info` (`:105-119`, dark `:247-258`),
    348 hits / 56 files. `--status-info` is blue (`214 90% 45%`) and is used for maintenance and
    minor incidents.
- Surface ramp `--surface`, `--surface-2`, `--surface-inset` (`:81-84`), 409 hits / 169 files
  (`(bg|from|to)-surface*`). `--background` `0 0% 100%`, `--card` `0 0% 98%`.
- Aurora gradient stops `--aurora-1|2|3` (`:92-94`, dark `:240-242`).
- `--grid-line` (`:122`), `--radius: 0.5rem` (`:72`).
- Density tokens `--d-pad|gap|row|num|title|chip|spark-h|card-r` (`:130-162`) with
  `.density-comfortable` / `.density-compact` overrides (`:142`, `:153`). Card radius is 14px /
  10px (`--d-card-r`). 131 `var(--d-*)` hits.
- Global CSS animations/effects at the bottom: `@keyframes bell-ring` + `.animate-bell-ring`
  (`:278-293`), `@keyframes aurora-float-1..4` (`:296-319`), `.ambient-grid` /
  `.ambient-grid-inverse` (`:320-331`), `.aurora-blob { filter: blur(60px) }` (`:333-339`),
  `.aurora-icon-stroke * { stroke: url(#checkstack-aurora-icon) }` (`:347-349`).
- `core/frontend/src/index.css:13-24` defines `@keyframes pulse-glow` (violet box-shadow). It is
  referenced nowhere else (dead code).
- `core/frontend/src/index.css:7-10` forces a system monospace stack on `.editor pre/code`.

### 1.2 Tailwind preset (`core/frontend/tailwind-preset.js`, 127 lines)

- Exported as public subpath `@checkstack/frontend/tailwind-preset` (`:9-18`), consumed by
  `core/frontend/tailwind.config.js` (content globs include `../*-frontend/src`, `../ui/src`,
  `../../plugins/*-frontend/src`) and by the dev server.
- `darkMode: ["class"]` (`:23`). Maps every token above to a colour (`:25-115`), including
  `aurora` (`:87-91`) and the nested `status.*` palette (`:93-114`).
- `borderRadius` overrides only `lg|md|sm` from `--radius` (`:117-121`).
- NO `fontFamily`, NO `fontSize`, NO `boxShadow` overrides: the app renders in Tailwind's default
  `font-sans` system stack, default type scale (`text-sm` = 14/20, `text-base` = 16/24) and default
  shadow scale.
- Plugins: `tailwindcss-animate`, `@tailwindcss/container-queries` (`:126`).

### 1.3 Fonts

- No webfont is loaded anywhere (no `@font-face`, no `@fontsource`, no Google Fonts link in
  `core/frontend/index.html`).
- CSP: the backend sets `Content-Security-Policy: default-src 'none'` only on `/api/*`
  (`core/backend/src/index.ts:379-386`). The SPA HTML and static assets are served without a CSP, so
  a Google Fonts link would work technically, but self-hosted deployments (air-gapped) and privacy
  rules argue for self-hosting.

### 1.4 Dark mode, density, performance providers and toggles

- `ThemeProvider` (`core/ui/src/components/ThemeProvider.tsx`, logic in `ThemeProvider.logic.ts`)
  toggles `.dark` on `<html>`, `Theme = "light" | "dark" | "system"`, storage key
  `checkstack-ui-theme`. A pre-paint inline script in `core/frontend/index.html:15-27` applies the
  class before React mounts. The boot splash (`index.html:34-75`) hard-codes the old violet
  (`hsl(262 83% 58%)`) and the old backgrounds.
- Theme is server-persisted: `theme-common` `getTheme` / `setTheme` (`core/theme-common/src/rpc-contract.ts`,
  both carry `meta.ai`), table `user_theme_preference` (`core/theme-backend/src/schema.ts`).
- `DensityProvider` (`core/ui/src/components/DensityProvider.tsx`) applies `.density-*` to a wrapper,
  `Density = "comfortable" | "compact"` (`DensityProvider.logic.ts:14`), localStorage only
  (`checkstack-ui-density`), NOT server-persisted, no `meta.ai` surface.
- `PerformanceProvider` (`core/ui/src/components/PerformanceProvider.tsx`): `isLowPower =
  manualLowPower || prefers-reduced-motion`; localStorage `checkstack-low-power`; runs a one-time
  rAF FPS probe that auto-enables low power below 50 fps and shows a toast. Not server-persisted.
- Mounts: `core/frontend/src/App.tsx:601-625`, `core/frontend/src/public-app.tsx:196-256`,
  `core/frontend/src/dev-main.tsx:30` (theme only).
- `theme-frontend` contributes six extensions (`core/theme-frontend/src/index.tsx:17-60`):
  `ThemeToggleMenuItem`, `PerformanceToggleMenuItem`, `DensityToggleMenuItem` into
  `UserMenuItemsSlot`; `ThemeSynchronizer`, `NavbarThemeToggle`, `NavbarPerformanceToggle` into
  `NavbarRightSlot`.
- `usePerformance` / `isLowPower` are used in 87 files (292 hits). The lint rule
  `checkstack/no-unguarded-animation` (`scripts/eslint-rules/no-unguarded-animation.mjs`,
  configured at `eslint.config.mjs:225`) warns on unguarded `animate-*`, `backdrop-blur*`,
  `fade-*`, `zoom-*`, `slide-*`.

### 1.5 The aurora layer and other effects (what the brief removes)

| Effect | Where | Evidence |
|---|---|---|
| `AmbientBackground` (aurora blobs + glow grid) | `core/ui/src/components/AmbientBackground.tsx` (82 lines), exported `core/ui/src/index.ts:73`, story `core/ui/stories/AmbientBackground.stories.tsx`, ONLY consumer `core/frontend/src/App.tsx:52,312,372` | wraps the whole app shell |
| Aurora icon gradient | `core/ui/src/components/Page.tsx:6-43` (`AuroraIconGradientDefs`), `:120` (`aurora-icon-stroke` on every PageHeader icon), `:136-139` aurora hairline `bg-gradient-to-r from-aurora-2/40`; test `core/ui/src/components/Page.header.test.tsx:73,78` | every page header |
| Aurora in charts | `core/ui/src/components/charts/TimeSeriesChart.tsx:305-311,379-390,429`, `charts/RadialGauge.tsx:127-129`, `charts/index.ts:5` | focal series + hero gauge |
| Aurora elsewhere | `core/dashboards-frontend/src/lib/palette.ts:9,11,46` (series + `fatal`), `core/metricstream-frontend/src/components/ExemplarLane.tsx:79`, `core/about-frontend/src/AboutHero.tsx:10-29` | |
| `pulse-glow` | `core/frontend/src/index.css:13-24` | dead keyframe |
| `backdrop-blur` | `core/frontend/src/App.tsx:319` (header), `core/command-frontend/src/components/SearchDialog.tsx:209`, `core/ui/src/components/CommandPalette.tsx:42`, `core/ui/src/components/CodeEditor/CodeEditor.tsx:152`, `core/dependency-frontend/src/components/DependencyMapPage.tsx:578,591,600,617,627,639,725`, `core/dependency-frontend/src/components/canvas/SystemNode.tsx:85` | 6 files |
| Header shadow | `core/frontend/src/App.tsx:318` `shadow-sm` | |
| Violet primary | `themes.css:11,46,49,169,203,206`; wordmark `App.tsx:337` `text-primary`; favicon `core/frontend/public/favicon.svg` (violet gradient + drop-shadow filter) also used by `core/ui/src/components/NotFound.tsx:131` | |
| Violet/purple literals | `core/api-docs-frontend/src/ApiDocsPage.tsx:146,156,161` (`text-purple-600`), `core/dependency-frontend/src/components/DependencyMapPage.tsx:655` + `canvas/SystemNode.tsx:174` (`bg-violet-400/60`, asserted by `SystemNode.test.tsx:88`), `core/backend-api/src/email-layout.ts:76,124` (purple email brand) | |
| Card elevation shadow (hand-rolled `detailCardSurface`) | `core/ui/src/components/DetailCard.tsx:24-33` defines it; the signature `0_10px_30px_-14px` / `from-surface-2 to-surface` is re-declared in 66 files (139 hits); guarded only for 7 files by `checkstack/no-inline-detail-card-chrome` (`eslint.config.mjs:262-288`) | |
| Card shadow in `Card` | `core/ui/src/components/Card.tsx:12` | 94 consumer files |
| Gradients | 147 hits / 80 files (`bg-gradient-*`, `linearGradient`, CSS gradients) | Appendix A.1 |
| Shadow classes | 199 hits / 120 files; 66x the detail-card shadow, `shadow-xl` 20, `shadow-md` 16, `shadow-lg` 15, `shadow-sm` 13, `shadow-primary` 8 (glow under active tabs/command palette), 5 coloured rgba glows in `core/ui/src/components/Toast.tsx` | Appendix A.2 |
| Left-border accent stripes | 144 hits / 81 files (`border-l-2..8`, `pillToneStyles[...].accent` stripes) | Appendix A.6 |
| Uppercase eyebrows | 114 hits / 66 files (`uppercase`), e.g. `core/ui/src/components/Menu.tsx`, `IDELayout/index.tsx`, `ScriptTestPanel.tsx`, `TemplateValueInput.tsx`, `charts/RequestWaterfall.tsx`, `charts/TraceWaterfall.tsx` | Appendix A.7 |
| Large radii | `rounded-(xl|2xl|3xl)` or `rounded-[var(--d-card-r)]` 111 hits / 91 files; `rounded-full` 203 hits / 119 files (pills, dots, avatars, spinners) | |
| `animate-*` | 70 hits / 43 files: `animate-pulse` 23, `animate-in` 21, `animate-spin` 11, `animate-out` 8, `animate-ping` 3, `animate-bell-ring` 2, accordion 2 | Appendix A.4 |
| `blur` | 28 hits / 18 files (backdrop-blur + `.aurora-blob` + `blur-*`) | Appendix A.5 |

Counts per package for the brief's grep list:

| Pattern | Total | Per package (hits) |
|---|---|---|
| `aurora` | 13 files | ui 9 files, dashboards-frontend, healthcheck-frontend (comment), about-frontend, secrets-frontend (comment), metricstream-frontend |
| `gradient` | 147 / 80 files | ui 53, dashboard-frontend 7, notification 6, auth 6, integration 5, automation 5, about 5, status-page 4, script-packages 4, announcement 4, ai 4, slo 3, secrets 3, satellite 3, pluginmanager 3, maintenance 3, dashboards 3, command 3, queue 2, infrastructure 2, incident 2, healthcheck 2, gitops 2, dependency 2, dashboards-common 2, catalog 2, cache 2, api-docs 2, anomaly 2, tips 1 |
| `backdrop-blur` | 12 hits / 6 files | dependency-frontend 8, ui 2, frontend 1, command-frontend 1 |
| `shadow-*` (incl. word `shadow`) | 199 / 120 files | ui 51, notification 9, dashboards 9, status-page 8, dependency 7, auth 7, anomaly 7, ai 7, healthcheck 6, command 6, automation 6, announcement 6, slo 5, secrets 5, integration 5, pluginmanager 4, maintenance 4, infrastructure 4, dashboard 4, satellite 3, gitops 3, frontend 3, catalog 3, cache 3, api-docs 3, about 3, script-packages 2, queue 2, incident 2, tips 1, theme 1 (+ non-visual "shadow" words in tracestream-backend 3, healthcheck-backend 3, backend-api 2, status-page-backend 1, automation-backend 1) |
| `violet/purple/indigo/fuchsia` | 8 files | themes.css, Page.tsx, RadialGauge.tsx (comments), dependency-frontend 3 files, api-docs-frontend, backend-api email-layout |
| `pulse-glow` | 1 file | `core/frontend/src/index.css` |
| Tailwind palette colours | 65 / 12 files | api-docs-frontend 27, ui 17 (`TerminalFeed.tsx` 14, `AnimatedNumber.tsx`, `StrategyConfigCard.tsx`), dependency-frontend 12, slo-frontend 7 (`AttributionChart`, `DowntimeTimeline`, `StreakCounter`), signal-frontend 2 (`useSignal.ts`) |
| Hard-coded hex | 95 / 29 files | backend-api 47 (`email-layout.ts` 46), ui 15 (`TerminalFeed.tsx`, `ColorPicker.tsx`, `CodeEditor/editorTheme.ts`, `DynamicForm/FormField.tsx`), notification-slack-backend 8, dependency-frontend 6 (`canvas/dependencyEdge.logic.ts`), rest are tests/non-visual |
| `rgba()` literals | 7 | `core/ui/src/components/Toast.tsx` 5, `DependencyMapPage.tsx` 1, `email-layout.ts` 1 |
| Literal `hsl(N ...)` | 3 | `core/ui/.storybook/preview.tsx:31-32` (story backgrounds), `index.html` boot splash |
| `animate-` | 70 / 43 files | ui 33, auth 16, script-packages 3, announcement 3, slo 2, gitops 2, dependency 2, ai 2, status-page, secrets, notification, maintenance, frontend, dashboards, command 1 each |

### 1.6 Typography usage that the new scale will shift

`text-xs` 1005, `text-sm` 747, `text-base` 44, `text-lg` 36, `text-xl` 13, `text-2xl` 30,
`text-3xl` 31, `text-4xl+`/`text-[Nrem]` 7, `text-[Npx]` 134, `font-medium` 412, `font-semibold`
193 (Atkinson has no 600: renders synthetic/nearest), `font-bold` 68, `tracking-*` 90, `font-mono`
180 / 91 files, `tabular-nums` used in only ~9 places (e.g. `charts/ChartCard.tsx:57`,
`AnimatedNumber.tsx:43`).

### 1.7 Status primitives that exist today (`core/ui`)

- `status-tone.ts`: `StatusPillTone = "ok" | "warn" | "down" | "unknown" | "info"`,
  `pillToneStyles` (pill/dot/accent/text/tint/border/tintHover) and `neutralToneStyle`. 135 hits /
  39 files import `pillToneStyles`.
- `StatusPill.tsx`: rounded-full tinted chip + dot + label; 19 consumer files.
- `StatusBadge.tsx`: an ICON chip (`tone: "ok"|"warn"|"error"|"info"|"neutral"`, `icon`, `label`
  only in tooltip), used by every `SystemStateBadgesSlot` filler and the stream viewers; 24 consumer
  files. NAME COLLISION with the brief's new `StatusBadge` (glyph + word).
- `HealthBadge.tsx`: legacy `healthy|degraded|unhealthy` pill on the `success/warning/destructive`
  palette; 3 consumers (`healthcheck-frontend/.../HealthCheckHistory.tsx`, `RunDetailPanel.tsx`,
  `ui/stories/Feedback.stories.tsx`).
- `charts/UptimeRibbon.tsx` (per-bucket segments, colour only, `RibbonStatus = ok|warn|down|unknown`
  from `charts/chart-math.ts`), `charts/CategoryRibbon.tsx`, `charts/StackedTimeline.tsx`,
  `charts/Sparkline.tsx`, `charts/StatTile.tsx` (KPI tile with tone/delta/sparkline, 7 consumer
  files), `charts/RadialGauge.tsx` (aurora hero gauge, 2 consumers), `MetricTile.tsx` (0 consumers),
  `StatusCard.tsx` (0 consumers), `AnimatedCounter.tsx` (2), `AnimatedNumber.tsx` (0, hard-codes
  `text-green-500`).

### 1.8 Status vocabularies across the codebase (canonical location)

There is NO single canonical status enum. The closest thing to a system status is
`SystemHealthStatusSchema = healthy | unhealthy | degraded | unknown`
(`core/healthcheck-common/src/schemas.ts:196-201`, run-level `HealthCheckStatusSchema` without
`unknown` at `:175-179`). `@checkstack/catalog-common` has no status of its own; it owns the
cross-plugin "needs attention" contract `SystemSignal { tone: "error"|"warn"|"info" }`
(`core/catalog-common/src/slots.ts:223-270`) and the `SystemSignalsSlot` (`:325`). Backend mirror:
`systemSignalsExtensionPoint` (`core/ai-backend/src/extension-points.ts:80-130`) feeding the
`system.issues` AI tool (`core/ai-backend/src/tools/system-issues.ts`). `dashboards-common` has its
own normaliser `DashboardStatus` + `toDashboardStatus()`
(`core/dashboards-common/src/data-frames.ts:89-95,227-258`).

Every vocabulary found (file:line):

| Domain | Values | Defined at | Current tone mapping |
|---|---|---|---|
| Health check run | healthy, unhealthy, degraded | `healthcheck-common/src/schemas.ts:175` | `healthcheck-frontend/.../HealthCheckSparkline.tsx:14`, `HealthStatusPill.tsx` |
| System health | + unknown | `healthcheck-common/src/schemas.ts:196` | `healthcheck-frontend/src/components/systemHealthBadge.logic.ts` (healthy/unknown = no badge) |
| Check config paused | `paused: boolean` | `healthcheck-common/src/schemas.ts:93` | none |
| Notification subject | healthy, unhealthy, degraded, unknown | `notification-common/src/schemas.ts:9` | |
| Dashboard status | healthy, degraded, unhealthy, unknown, maintenance | `dashboards-common/src/data-frames.ts:89` | `dashboards-frontend/src/lib/palette.ts:24-31` (maintenance = blue info) |
| Public status page | operational, degraded, partial_outage, major_outage, maintenance, unknown | `status-page-common/src/widget-types.ts:31` | `status-page-frontend/src/renderers.tsx:84-130` (maintenance = blue) |
| SLO tier (derived) | healthy, at-risk, degraded, breaching | `slo-frontend/src/components/sloDisplay.logic.ts:83-125` | down/warn/warn/ok |
| SLO signal | breaching=error, open downtime=warn, at risk=warn | `slo-common/src/signals.ts:40-55` | |
| Incident status | investigating, identified, fixing, monitoring, resolved | `incident-common/src/schemas.ts:8` | neutral (words only), `incident-frontend/src/utils/badges.logic.ts:48-80` |
| Incident severity | minor, major, critical | `incident-common/src/schemas.ts:21` | info/warn/down (`badges.logic.ts:84-105`); signal `incident-common/src/signals.ts:19` |
| Incident health override | degraded, unhealthy | `incident-common/src/schemas.ts:37` | warn/down |
| Maintenance status | scheduled, in_progress, completed, cancelled | `maintenance-common/src/schemas.ts:7` | info/warn/... (`maintenance-frontend/src/utils/badges.tsx:26-40`); signal tone `info` (`maintenance-common/src/system-signals.ts:54`) |
| Anomaly state | suspicious, anomaly, recovered | `anomaly-common/src/schema.ts:11` | warn/info/none (`anomaly-common/src/signals.ts:43-50`) |
| Dependency derived state | info, degraded, down | `dependency-common/src/schemas.ts:23` | info/warn/error (`dependency-common/src/signals.ts:19-32`) |
| Dependency impact type | informational, degraded, critical | `dependency-common/src/schemas.ts:13` | config, not a status |
| Logstream important event | new_pattern, spike, silence, silence_recovered, threshold | `logstream-common/src/schemas.ts:640` | `logstream-frontend/src/lib/severity-tone.ts:108-130` |
| Log severity level | fatal, error, warn, info, debug, trace | `logstream-common/src/severity.ts` | `severity-tone.ts:31-95`, `dashboards-frontend/src/lib/palette.ts:40-48` |
| Metricstream important event | series_cap, scrape_failing, silence, silence_recovered | `metricstream-common/src/schemas.ts:382` | `metricstream-frontend/src/lib/event-visual.ts:31-42` |
| Tracestream important event | silence, silence_recovered, rate_limited, span_cap_exceeded, span_bytes_exceeded, service_cap_exceeded, operation_cap_exceeded, error_spike | `tracestream-common/src/schemas.ts:437` | `tracestream-frontend/src/lib/event-visual.ts:28-60` |
| Span status | unset, ok, error | `telemetry-common/src/records.ts:133`; filter `tracestream-common/src/schemas.ts:205` | |
| Linked stream status | `lastImportantEvent.type` | `telemetry-common/src/system-links.ts:89-100` | `logstream-frontend/src/lib/system-signals.logic.ts`, `tracestream-frontend/src/lib/linked-stream-signals.ts` |
| Automation run | pending, running, waiting, success, failed, cancelled, skipped | `automation-common/src/schemas.ts:818` | `automation-frontend/src/pages/run-status-pill.tsx:13-21` |
| Automation step | pending, running, success, failed, skipped, waiting | `automation-common/src/schemas.ts:830` | `RunDetailPage.tsx:63-100`, `core/ui/src/components/Stepper.tsx:34-45` |
| Automation enabled | enabled, disabled | `automation-common/src/schemas.ts:783` | |
| GitOps provenance | synced, error, orphaned | `gitops-common/src/provenance-types.ts:3` | `gitops-frontend/src/components/statusTone.ts`, `providerSyncHealth.logic.ts:30-35` |
| Satellite | online, offline; sync pending, syncing, ready, error | `satellite-common/src/schemas.ts:11`, `protocol.ts:221` | `satellite-frontend/src/components/SatelliteStatusBadge.tsx:14-15` |
| Queue | job pending, waiting, active, delayed, completed, failed; lag none, warning, critical | `queue-common/src/schemas.ts:62,106` | `queue-frontend/src/components/jobDisplay.logic.ts`, `JobStatePill.tsx` |
| Integration delivery | pending, success, failed, retrying | `integration-common/src/schemas.ts:9` | `integration-frontend/src/components/connectionStatus.logic.ts` |
| Notification delivery attempt | success, failure | `notification-common/src/schemas.ts:292` | `notificationDisplay.logic.ts` |
| Script packages | install idle/installing/ready/error; migration idle/migrating/completed/error; host sync pending/syncing/ready/error; audit low/moderate/high/critical | `script-packages-common/src/schemas.ts:160,188,208,354` | `script-packages-frontend/src/pages/status-display.ts` |
| Plugin install event | started, succeeded, failed | `pluginmanager-common/src/schemas.ts:103` | `pluginDisplay.logic.ts`, `eventDisplay.logic.ts` |
| Announcement severity | info, warning, critical | `announcement-common/src/schemas.ts:9` | `announcement-frontend/src/components/StatusPill.tsx` |
| Bulk action result | deleted, resolved, notFound, forbidden, error | `incident-common/src/schemas.ts:283`, `maintenance-common/src/schemas.ts:249` | |
| Secrets | (display-derived) | `secrets-frontend/src/components/secretsDisplay.logic.ts`, `secretToneStyles.ts` | |
| Dashboard thresholds | ok, warn, down, info, primary, muted (STORED in dashboard JSON) | `dashboards-common/src/visualization-options.ts:8`, CSS `dashboards-frontend/src/lib/thresholds.ts:14-21` | |
| Bar gauge display mode | gradient, basic (default `gradient`, STORED) | `dashboards-common/src/visualization-options.ts:105` | |

### 1.9 Worst-status sources the favicon could use

- Live: signal `SYSTEM_STATUS_CHANGED` (`core/healthcheck-common/src/index.ts:97-112`,
  `previousStatus`/`newStatus` on `SystemHealthStatusSchema`), `HEALTH_CHECK_RUN_COMPLETED` (`:71`).
- Bulk read: `healthcheck.getBulkSystemHealthStatus` (`core/healthcheck-common/src/rpc-contract.ts:1162`),
  public userType, `recordKey`-filtered.
- Cross-plugin aggregate: frontend `SystemSignalsSlot` (headless fillers, used by the current
  dashboard), backend `systemSignalsExtensionPoint` + `system.issues` (AI tool only, no RPC/UI
  route). `SystemSignalTone` cannot express maintenance (maintenance contributes `tone: "info"`).

### 1.10 Charts

- `recharts ^3.8.1` only in `core/dashboards-frontend/package.json:32` and
  `core/slo-frontend/package.json:36`; `@xyflow/react` in dependency-frontend. All `@checkstack/ui`
  charts are hand-rolled SVG (`core/ui/src/components/charts/*`).
- Colour sources: `dashboards-frontend/src/lib/palette.ts` (`SERIES_COLORS` mixes chart, aurora and
  status tokens; `STATUS_CSS` maintenance = `--status-info`; `LOG_LEVEL_CSS.fatal` = aurora-3),
  `dashboards-frontend/src/lib/thresholds.ts:14-21`, `slo-frontend/src/components/SloTrendChart.tsx:85-145`
  (`--primary` gradient fill, `--destructive` target line), `ui/charts/UptimeRibbon.tsx:5-17`,
  `StatTile.tsx:12-22`, `TimeSeriesChart.tsx` (aurora), `RadialGauge.tsx` (aurora),
  `DistributionBar.tsx`, `StackedTimeline.tsx`, `TraceWaterfall.tsx`, `RequestWaterfall.tsx`,
  `Sparkline.tsx`, `ChartTooltip.tsx`, `CategoryRibbon.tsx`, healthcheck auto-charts
  (`healthcheck-frontend/src/auto-charts/AutoChartGrid.tsx`, `tile-model.logic.ts`,
  `BaselineChips.tsx`, `SingleRunChartGrid.tsx`), `HealthCheckLatencyChart.tsx`,
  `RunDetailPanel.tsx`, `ExpandedResultView.tsx`, tracestream `TracesTab.tsx`/`OverviewTab.tsx`,
  metricstream `ExemplarLane.tsx`, dependency `canvas/dependencyEdge.logic.ts` (hex + palette),
  `DependencyMapPage.tsx` legend (palette), slo `AttributionChart.tsx`, `DowntimeTimeline.tsx`,
  `StreakCounter.tsx` (amber/orange flames).
- Recharts animation: `TimeSeriesViz.tsx:444,465,480` `isAnimationActive={animate}`;
  `SloTrendChart.tsx:146` off.

### 1.11 Accessibility today

- Focus: `focus-visible:ring-2 ring-ring ring-offset-2` in Button/Badge/StatusBadge (53
  `focus(-visible):ring` hits, 23 `ring-offset`); ring is violet.
- No automated contrast test. Status triad comments claim colourblind safety but nothing verifies it.
- Storybook (`core/ui/.storybook/preview.tsx`) has a theme switcher (`withThemeByClassName`) and story
  backgrounds hard-coded to the old `hsl(0 0% 100%)` / `hsl(240 10% 4%)` (`:31-32`).

### 1.12 Other surfaces on the old brand

- Public status page brand override writes `--primary` from `theme.brandColorHsl`
  (`core/status-page-frontend/src/pages/PublicStatusPage.tsx:418`, schema
  `core/status-page-common/src/schemas.ts:15-22`).
- Email chrome: `core/backend-api/src/email-layout.ts` (purple CTA, grid pattern matching
  `ambient-grid`, 46 hex literals). Notification strategy colour defaults `#3b82f6`
  (`core/backend-api/src/notification-strategy.ts:305`, `plugins/notification-smtp-backend/src/index.ts:60`),
  Slack severity colours (`plugins/notification-slack-backend/src/index.ts:93-95`).
- Monaco: `core/ui/src/components/CodeEditor/editorTheme.ts:20-25` (VS Code token hex).
- Docs screenshots pipeline: `core/screenshots` (sets theme and low-power keys, `config.ts:43-46`).

---

## 2. Target state

### 2.1 Token set (one source, HSL triples kept)

Keep the `--name: H S% L%` + `hsl(var(--name) / a)` mechanism (alpha modifiers, plugin
compatibility). Re-point legacy names at the new values so the 400+ existing utility uses repaint
without a codemod, and add the Porcelain names as the documented vocabulary.

| Porcelain token (new CSS var) | Light | Dark | Legacy aliases re-pointed to it |
|---|---|---|---|
| `--ground` | #F3F3EF | #121416 | `--background` |
| `--surface` | #FCFCFA | #1A1D20 | `--card`, `--popover`, `--surface-2` (deprecated) |
| `--inset` | #ECECE6 | #22262A | `--surface-inset`, `--muted`, `--secondary` |
| `--ink` | #17191C | #E8E9E6 | `--foreground`, `--card-foreground`, `--popover-foreground`, `--surface-foreground`, `--secondary-foreground`, `--primary` (filled button) |
| `--ink-contrast` | #FCFCFA | #17191C | `--primary-foreground` |
| `--muted-ink` | #575C64 | #9EA3AB | `--muted-foreground` |
| `--border` | #DCDCD4 | #2E3338 | `--grid-line` |
| `--border-strong` | #B8B9B0 | #464C53 | (new) |
| `--input` | see 2.10 (must reach 3:1) | | |
| `--link` (the brief's "accent", cobalt) | #24409E | #93A6F2 | `--ring` |
| `--selection` | cobalt @ 10-14% | cobalt @ 18% | (new; `::selection`, selected row, current nav/tab underline uses `--link`) |
| `--hover` | inset | inset | `--accent` (kept as neutral hover tint, shadcn meaning) |
| `--status-up` | #1E7A55 | #44C08A | `--status-ok`, `--success` |
| `--status-degraded` | #B56A00 | #E6A73E | `--status-warn`, `--warning` |
| `--status-down` | #C42A1C | #FF6F61 | `--status-down`, `--destructive` |
| `--status-maintenance` | #7A7F87 | #8A9099 | (new; replaces blue for maintenance) |
| `--status-nodata` | = muted-ink | = muted-ink | `--status-unknown` |
| `--status-neutral` | = muted-ink | = muted-ink | `--status-info`, `--info` (info is NEVER blue) |
| `--chart-1..6` | categorical, no violet, no status hues (see 2.8) | | |
| `--shadow-float` | one floating-layer shadow | dark variant | Tailwind `shadow-lg|xl|2xl` |
| `--radius-control` 4px, `--radius-card` 6px | | | `--radius` (=6px), `--d-card-r` (=6px fixed) |

DELETE: `--aurora-1..3`, `@keyframes aurora-float-*`, `.aurora-blob`, `.ambient-grid*`,
`.aurora-icon-stroke`, `pulse-glow`, the preset `aurora` colour, Storybook literal HSL backgrounds.
Keep `bell-ring` only if the notifications section keeps the animation (gate behind `isLowPower`).

Foreground for solid status fills (`--status-*-foreground`) stays for solid chips/heartbeat ticks
but solid status fills are limited to glyphs, heartbeat ticks and SLO bars (no big status fills).

### 2.2 Tailwind preset (`core/frontend/tailwind-preset.js`)

- `colors`: add `ground`, `ink` (`DEFAULT`, `contrast`), `link`, `selection`, `hover`,
  `border.strong`, `status.{up,degraded,down,maintenance,nodata,neutral}` (keep `status.ok|warn|
  unknown|info` as aliases for one release, plus `success|warning|info|destructive`). Remove `aurora`.
- `fontFamily`: `sans: ['"Atkinson Hyperlegible Next"', 'system-ui', ...]`,
  `mono: ['"Atkinson Hyperlegible Mono"', 'ui-monospace', ...]`.
- `fontSize` (px/lh, overriding Tailwind's scale so existing classes adopt the new scale):
  `xs` 12/16, `sm` 13/18, `base` 14/20, `lg` 16/22, `xl` 20/26, `2xl` 26/32 (h1, weight 700),
  `3xl` 26/32 (clamp; 31 uses of `text-3xl` today would otherwise grow), `kpi` 40/44, `wall` 64/68.
- `fontWeight`: document 400/500/700 only; map `semibold` to 700 (Atkinson has no 600) so the 193
  `font-semibold` uses render a real face, not a synthesised one.
- `borderRadius`: `none` 0, `sm` 2px, `DEFAULT`/`md` 4px (controls), `lg`/`xl`/`2xl`/`3xl` 6px
  (cards; clamps the 111 large-radius uses), `full` kept (avatars/spinners only, see lint).
- `boxShadow`: `sm`, `DEFAULT`, `md`, `inner` -> `none`; `lg`, `xl`, `2xl` -> `var(--shadow-float)`.
  This kills resting card shadows globally; arbitrary `shadow-[...]` must be removed by hand.
- `backgroundImage`: no change needed; gradients are removed by hand (lint guards new ones).
- Plugin utilities (in `themes.css` `@layer utilities`): `.numeric` (`font-variant-numeric:
  tabular-nums slashed-zero`), `.unit` (0.6em, muted), `.hatch` (45deg maintenance hatching from
  `--status-maintenance`), `.focus-ring` (2px `--link`, offset 2px).

### 2.3 Density

Keep `DensityProvider` and the `--d-*` mechanism but re-base it on the 4px grid and the fixed radii:

| Token | comfortable | compact |
|---|---|---|
| `--d-control-h` (new) | 32px | 28px |
| `--d-nav-row` (new) | 34px | 30px |
| `--d-row` (table/list row) | 40px | 32px |
| `--d-pad` (card padding) | 16px (12px vertical) | 12px (8px vertical) |
| `--d-gap` | 16px | 8px |
| `--d-num` (card KPI) | 26px | 20px |
| `--d-title` | 13px | 13px |
| `--d-chip` | 12px | 12px |
| `--d-spark-h` / heartbeat height | 20px | 16px |
| `--d-card-r` | 6px | 6px (deprecated, use `rounded-lg`) |

Mockup reference: controls 32px, nav rows 34px, card padding 12px 16px, card radius 6px, h1 26/32
(`R3System.dc.html`, `R3Home.dc.html`).

### 2.4 Fonts

Self-host. Recommended source: the `@fontsource` packages for Atkinson Hyperlegible Next (400/500/700)
and Atkinson Hyperlegible Mono (400/500) added to `@checkstack/frontend` (the host; Module
Federation remotes inherit the document fonts). Import only the latin + latin-ext subsets and only
the weights above in `core/frontend/src/index.css` (and the public status bundle entry), add
`<link rel="preload" as="font" type="font/woff2" crossorigin>` for 400 + 700 latin in
`core/frontend/index.html` and the public HTML emitted by `core/frontend/src/build/emit-public-html.ts`,
`font-display: swap`, size-adjusted `system-ui` fallback to limit layout shift. License: SIL OFL
(add to third-party notices). Rationale: works air-gapped, no third-party request (GDPR), no CSP
change ever needed if a CSP is later added to HTML. Exact package names/versions to be verified at
implementation time (`bun run` dependency rules apply; `dependencies.md` is about workspace deps so
no tsconfig reference change).

Mono is restricted to identifiers, times and numbers. `font-mono` is used in 91 files today; the
system-page/home/table sections must audit that each is an identifier/number (labels in mono are
banned). Monaco keeps its own code font (open question 6).

### 2.5 Dark mode

Unchanged mechanism (`.dark` on `<html>`, pre-paint script, server-persisted preference). Changes:
boot splash colours in `core/frontend/index.html` move to ground/ink tokens (literal values mirror
`themes.css`, add a comment + a test that they match); Storybook backgrounds use ground values. Kiosk
(`?kiosk`, wall section) forces dark by rendering inside a `.dark` scope AND temporarily setting the
`<html>` class (portals render into `body`, so a subtree `.dark` wrapper alone would leave tooltips
light): add `ThemeProvider` prop `forcedTheme?: ResolvedTheme` that overrides without persisting.

### 2.6 Appearance settings (theme-frontend) and AI parity

The top bar in the brief has no theme/performance toggles. Move all three to Settings > Personal >
Appearance (one page: Theme light/dark/system, Density comfortable/compact, Reduce motion on/off).
Remove `NavbarThemeToggle`, `NavbarPerformanceToggle` (NavbarRightSlot) and the three
`UserMenuItemsSlot` items (or keep only a "Appearance" link in the account menu). Persist density and
reduce-motion server-side so they follow the user across browsers and so an agent can set them:

- `theme-common`: add `AppearanceSchema = z.object({ theme: ThemeSchema, density: z.enum(["comfortable","compact"]), reduceMotion: z.boolean() })`;
  procs `getAppearance` (`meta.ai: { effect: "read", description: "Get the current user's appearance settings: theme (light, dark or system), density (comfortable or compact) and reduce motion." }`)
  and `setAppearance` (partial input, `effect: "mutate"`). Keep `getTheme`/`setTheme` as
  `{ coveredBy: "theme.setAppearance" }` aliases for one release.
- `theme-backend`: new migration adding `density text not null default 'comfortable'` and
  `reduce_motion boolean not null default false` to `user_theme_preference` (append-only, via
  `bun run --filter '@checkstack/theme-backend' generate`).
- `ThemeSynchronizer` becomes `AppearanceSynchronizer` and seeds `DensityProvider` +
  `PerformanceProvider` from the server for logged-in users (localStorage stays the anonymous /
  first-paint source).

### 2.7 Low-power / reduce motion after the effects are gone

With aurora, blur and glows deleted, `isLowPower` still has work, but much less:

| Still needs gating | Where |
|---|---|
| Overlay enter/exit (`animate-in/out`, fade/zoom/slide) | `Dialog.tsx`, `Sheet.tsx`, `Popover.tsx`, `Select.tsx`, `Tooltip.tsx`, `NavItem.tsx`, `Toast.tsx`, `Tabs.tsx`, charts `DistributionBar`, `StackedTimeline`, `StatTile` |
| Skeleton shimmer `animate-pulse` | `Skeleton.tsx`, 23 hits |
| Spinners `animate-spin` | `LoadingSpinner.tsx`, `Spinner.tsx`, `SubscribeButton.tsx`, 11 hits |
| `animate-ping` live dots | 3 hits; the new `FreshnessIndicator` must NOT pulse at all (static square), so no gate needed |
| Value interpolation | `AnimatedCounter`, `AnimatedNumber`, `useAnimatedNumber` |
| Recharts animation | `dashboards-frontend/.../TimeSeriesViz.tsx` (`animate` flag) |
| Dependency map | React Flow animated edges / `hover:-translate-y-0.5` in `canvas/SystemNode.tsx:85` |
| Wall auto-rotate / clock tick | wall section |
| Bell ring | `animate-bell-ring` |

Recommendation: rename the user-facing concept to "Reduce motion" (keep `usePerformance().isLowPower`
as the API for compatibility; add `reduceMotion` alias), and remove the FPS auto-probe + its toast
from `PerformanceProvider` (it existed because aurora/blur were expensive; with them gone the probe
mostly produces false positives on throttled background tabs). Keep honouring
`prefers-reduced-motion`. Update the lint rule message and `docs/.../frontend/performance.md`.

### 2.8 Charts

- One chart token module in `@checkstack/ui`: `chartColors` = `{ series: string[] (chart-1..6),
  grid: border, axis: muted-ink, tooltip: surface/ink/border, status: { up, degraded, down,
  maintenance, nodata } }` and a `seriesColor(index)` helper. `dashboards-frontend/src/lib/palette.ts`
  re-exports from it (no aurora, no status hues in the categorical series).
- Categorical palette (proposal, validate light + dark with the dataviz validator before merge):
  cobalt `#24409E/#93A6F2`, slate `#575C64/#9EA3AB`, teal-blue `#1F6F8B/#5FB3CF`, ochre-brown
  `#7A5C3A/#C49A6C`, steel `#3E5C76/#8FB0CC`, olive-grey `#5F6550/#A7AE93`. No violet, no
  green/amber/red (those mean status).
- The focal/p50 series is ink (or cobalt), never a gradient area; area fills are flat 8-12% alpha of
  the series colour; target/threshold lines use `--border-strong` dashed, breach markers use the
  status colour WITH a glyph in the tooltip/legend.
- `SloTrendChart` drops the `--primary` gradient; target line `--border-strong` dashed.
- Log level colours: fatal/error -> down, warn -> degraded, info/debug/trace -> muted (no blue, no
  aurora).
- `ThresholdColorSchema` value `info` renders neutral and `primary` renders ink (stored values kept).
  Bar gauge `displayMode: "gradient"` (stored) renders as stepped/segmented solid fills; keep the
  enum value, relabel it "Segmented" in the editor.

### 2.9 Status glyph model and mapping

Canonical presentational enum `StatusKind = "up" | "degraded" | "down" | "maintenance" | "nodata" |
"paused"` with `"neutral"` used where a value carries no status (lifecycle words). The enum and pure
helpers live in `@checkstack/common` (foundation layer, usable by every `*-common`, backend and the
AI layer without violating dependency direction); `@checkstack/ui` re-exports and renders it. Each
domain keeps its own mapper next to its schema (in its `*-common`, so the backend `system.issues`
contributor and the frontend agree). Ranking for "worst": `down` 5 > `degraded` 4 > `maintenance` 3
> `nodata` 2 > `paused` 1 > `up` 0 (see open question 2).

| Domain value | Glyph | Word shown | Notes |
|---|---|---|---|
| System/check `healthy` | up | Up | |
| `degraded` | degraded | Degraded | |
| `unhealthy` | down | Down | the UI word changes from "Unhealthy" to "Down"; API value unchanged |
| `unknown` (system) | nodata | No data | |
| check config `paused: true` | paused | Paused | overrides run status in lists |
| active maintenance on system | maintenance | Maintenance | overlay; health still shown on hover |
| Dashboard `healthy/degraded/unhealthy/unknown/maintenance` | up/degraded/down/nodata/maintenance | | `toDashboardStatus` gets `toStatusKind` sibling |
| Public `operational` | up | Operational | |
| Public `degraded` | degraded | Degraded | |
| Public `partial_outage` | degraded | Partial outage | |
| Public `major_outage` | down | Major outage | |
| Public `maintenance` | maintenance | Maintenance | grey hatch replaces blue |
| Public `unknown` | nodata | Unknown | |
| SLO healthy | up | Healthy | SloScale bar in up colour |
| SLO at-risk | degraded | At risk | |
| SLO degraded (open downtime) | degraded | Degraded | |
| SLO breaching | down | Breaching | |
| SLO no availability yet (`currentAvailability === null`) | nodata | No data | |
| Incident severity critical | down | Critical | the coloured dimension of an incident row |
| Incident severity major | degraded | Major | |
| Incident severity minor | degraded | Minor | today blue `info`; open question 3 |
| Incident status (all 5) | neutral | words | lifecycle never coloured; `resolved` may show up glyph in history only |
| Incident health override degraded / unhealthy | degraded / down | | |
| Maintenance in_progress | maintenance | In progress | |
| Maintenance scheduled | neutral (maintenance outline in "soon" tasks) | Scheduled | |
| Maintenance completed / cancelled | neutral | words | |
| Anomaly anomaly | degraded | Anomaly | |
| Anomaly suspicious | neutral | Suspicious | |
| Anomaly recovered | up (history only) | Recovered | |
| Dependency derived down / degraded / info | down / degraded / neutral | Upstream down / Upstream degraded / Dependency info | |
| `SystemSignalTone` error / warn / info | down / degraded / neutral | | add optional `status?: StatusKind` to `SystemSignal` so maintenance/nodata/paused survive aggregation |
| Logstream spike | degraded | Error spike | today `error`; open question 4 |
| Logstream threshold | degraded | Threshold | |
| Logstream / metric / trace `silence` | nodata | Stream silent | dashes mean unknown |
| `silence_recovered` | up | Recovered | |
| Logstream new_pattern | neutral | New pattern | |
| Metricstream scrape_failing | down | Scrape failing | |
| Metricstream series_cap | degraded | Series cap | |
| Tracestream error_spike | degraded | Error spike | |
| Tracestream rate_limited / *_cap_exceeded / span_bytes_exceeded | degraded | | |
| Log level fatal, error / warn / info, debug, trace | down / degraded / neutral | level word | colour only with glyph in a level column |
| Span status error / ok / unset | down / up / neutral | | |
| Automation run success / failed | up / down | | |
| Automation run waiting | paused | Waiting | two bars, uncoloured |
| Automation run pending, running, cancelled, skipped | neutral | words | running shows a static "running" word (spinner gated) |
| Automation step (same as run) | | | `Stepper.tsx` |
| Automation disabled | paused | Disabled | |
| GitOps synced / error / orphaned / never synced | up / down / degraded / nodata | | |
| Satellite online / offline | up / down | | |
| Satellite sync ready / error / pending, syncing | up / down / neutral | | |
| Queue lag none / warning / critical | up / degraded / down | | |
| Queue job completed / failed / active, waiting, pending, delayed | up / down / neutral | | |
| Integration delivery success / failed / retrying / pending | up / down / degraded / neutral | | |
| Notification delivery success / failure | up / down | | |
| Script packages ready / error / installing, idle, migrating | up / down / neutral | | audit critical/high -> down/degraded, moderate/low neutral |
| Plugin install succeeded / failed / started | up / down / neutral | | |
| Announcement critical / warning / info | down / degraded / neutral | | |
| Bulk result error, forbidden / notFound / deleted, resolved | down / neutral / up | | |

### 2.10 Accessibility

Measured WCAG contrast of the brief's tokens (script in Appendix B):

| Pair | Light | Dark | Verdict |
|---|---|---|---|
| ink on surface / ground / inset | 17.2 / 15.8 / 14.9 | 13.9 / 15.2 / 12.5 | pass |
| muted on surface / ground / inset | 6.6 / 6.1 / 5.7 | 6.7 / 7.3 / 6.0 | pass |
| link (cobalt) on surface / ground | 8.9 / 8.2 | 7.2 / 7.9 | pass |
| up on surface / ground / inset | 5.2 / 4.8 / 4.5 | 7.4 / 8.1 / 6.6 | pass (inset borderline 4.46) |
| degraded on surface / ground / inset | 4.07 / 3.76 / 3.52 | 8.0 / 8.8 / 7.2 | LIGHT FAILS 4.5:1 for text |
| down on surface / ground / inset | 5.5 / 5.1 / 4.8 | 6.2 / 6.8 / 5.6 | pass |
| maintenance on surface / ground | 3.92 / 3.62 | 5.3 / 5.7 | LIGHT FAILS 4.5:1 for text |
| border-strong on surface | 1.93 | 1.95 | fails 3:1 if used as the only input boundary |
| filled ink button text | 17.2 | 13.9 | pass |

Proposed fixes: split each status into `--status-x` (glyph/tick fill, needs 3:1 as a graphical
object: all pass) and `--status-x-text` (text, needs 4.5:1): light degraded text `#9A5A00` (5.3 on
surface, 4.9 on ground, 4.6 on inset), light maintenance text `#666B73` (5.2/4.8/4.5), light up text
on inset `#1B7050` (5.9/5.4/5.1). Input boundary `--input`: light `#85877F` (3.5 on surface),
dark `#737980` (3.9). Pending maintainer sign-off (open question 1).

Verification approach: a bun unit test `core/ui/src/tokens.contrast.test.ts` that parses
`themes.css` (light + `.dark` blocks), resolves aliases, and asserts the WCAG ratio for a declared
matrix of `{fg, bg, min}` pairs (text 4.5, large text/glyph/UI boundary 3.0, focus ring vs both
adjacent colours 3.0). Plus `@axe-core/playwright` colour-contrast checks on Storybook stories in
CI (optional, M) and a Storybook "Foundations / Contrast" story rendering the matrix.

Focus ring: `--ring` = `--link`; every interactive primitive uses `focus-visible:outline-none
focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2
focus-visible:ring-offset-[hsl(var(--surface))]` (exported as `focusRing` class constant from
`@checkstack/ui`). Cobalt passes 3:1 against surface, ground and inset in both themes. Glyphs and
strips stay `aria-hidden` with the word adjacent, or carry `role="img"` + `aria-label` when alone
(heartbeat: per-bucket `<title>`, plus a summary `aria-label` "24 h: 92 up, 3 degraded, 1 down").

### 2.11 Logo, mark and live favicon

- New `AppMark` component in `@checkstack/ui` (ink square, check notched out, `R3Foundations.dc.html:21`)
  replaces `<img src="/favicon.svg">` in `core/frontend/src/App.tsx:333` and
  `core/ui/src/components/NotFound.tsx:131`. Wordmark `Checkstack` in ink, 700, not `text-primary`.
- `core/frontend/public/favicon.svg` replaced with the ink mark (no gradient, no filter); add
  `favicon-degraded.svg`, `favicon-down.svg`, `favicon-maintenance.svg` (or build SVG data URIs at
  runtime from the glyph renderer; preferred, no extra files, works on the public host).
- `useDocumentStatusIcon({ status })` in `@checkstack/ui` swaps `<link rel="icon">` (and
  `document.title` prefix e.g. "(1 down) ") to the worst-status glyph; `up`/`nodata`/`paused` show
  the mark.
- Data: the frontend needs one cheap, live "worst status across what I can see" value. Do NOT
  re-implement a per-page aggregation. Use the Home triage aggregate that the Home section is
  introducing (expected: an RPC that promotes the `systemSignalsExtensionPoint` /
  `system.issues` aggregation to a UI-callable query, scope-aware), refetched on
  `SYSTEM_STATUS_CHANGED` and the incident/SLO/anomaly change signals. Until that exists, a fallback
  is `healthcheck.getBulkSystemHealthStatus` over the user's visible systems + `SYSTEM_STATUS_CHANGED`
  (health only). The favicon hook lives in `core/frontend` (host shell), mounted once in
  `AppShellLayout`; the status-page public app uses the page's own overall `PublicStatus`.

---

## 3. Work breakdown

Ordered so each step is shippable and keeps the app coherent. Every step ends with
`bun run lint`, `bun run typecheck`, `bun run test` (via `run-tests.ts`), Storybook build.

### F1. Token layer + preset (M)

- Files: `core/ui/src/themes.css`, `core/frontend/tailwind-preset.js`, `core/frontend/src/index.css`
  (delete `pulse-glow`), `core/frontend/index.html` (boot splash colours), `core/ui/.storybook/preview.tsx`
  (backgrounds), `core/ui/.storybook/preview.css`.
- Changes: section 2.1 values, aliases, new tokens, delete aurora/ambient/pulse-glow CSS, radius,
  shadow, fontFamily/fontSize/fontWeight overrides (2.2), utilities `.numeric`, `.unit`, `.hatch`,
  `.focus-ring`, `::selection`.
- New API: `export const focusRing: string` (`core/ui/src/utils/focus.ts`), `export const tokens`
  (typed list of token names for stories/tests, `core/ui/src/tokens.ts`).
- Tests: `core/ui/src/tokens.contrast.test.ts` (2.10); `core/frontend/src/boot-splash.test.ts`
  asserting splash literals equal `themes.css` ground/ink; preset snapshot test that `aurora` is
  absent and radius/shadow clamps exist.
- Docs: rewrite `docs/src/content/docs/developer-guide/frontend/theming.md` (Porcelain tokens table,
  alias table, rules: accent only for links/focus/selection, one filled ink button, glyph with every
  status colour, radius 4/6/0, borders not shadows, mono only for identifiers/numbers, no
  gradients/glow/blur/violet/left-border cards/uppercase eyebrows). Regenerate docs index
  (`bun run generate:docs-index`) + patch changeset for `@checkstack/ai-backend`.
- Changeset: `@checkstack/ui` minor, `@checkstack/frontend` minor (BREAKING: aurora tokens and
  `aurora` Tailwind colour removed; `--primary` is now ink; `--info`/`--status-info` are neutral;
  default type scale and shadow scale changed for all plugins using the preset).
- AI parity: none (no procedures).

### F2. Fonts (S)

- Files: `core/frontend/package.json` (fontsource deps), `core/frontend/src/index.css`,
  `core/frontend/index.html` (preload), `core/frontend/src/build/emit-public-html.ts` (+ its test),
  `core/frontend/src/public-app.tsx` entry CSS, `core/dev-server/src/dev-frontend.ts` if it emits its
  own HTML, `core/ui/.storybook/preview.css`, `core/screenshots` (wait for `document.fonts.ready`).
- Tests: `emit-public-html.test.ts` asserts the preload links; a Playwright smoke in `core/e2e`
  asserting `document.fonts.check('14px "Atkinson Hyperlegible Next"')`.
- Docs: theming page "Typography" section; third-party licence notice.
- Changeset: `@checkstack/frontend` minor.

### F3. Remove the aurora layer and effects (M)

- Delete `core/ui/src/components/AmbientBackground.tsx`, its export (`core/ui/src/index.ts:73`) and
  story; replace the wrapper in `core/frontend/src/App.tsx:312-372` with a plain
  `div.bg-background text-foreground font-sans` (the shell itself is redesigned by the navigation
  section; this step only removes the effect). Header `App.tsx:316-320`: drop `shadow-sm` and
  `backdrop-blur-sm`, opaque `bg-surface`.
- `core/ui/src/components/Page.tsx`: delete `AuroraIconGradientDefs`, `aurora-icon-stroke`, the
  gradient hairline; update `Page.header.test.tsx:73,78` (assert NO gradient defs and no icon by
  default, see C-PageHeader in F6).
- Charts: `TimeSeriesChart.tsx`, `RadialGauge.tsx`, `charts/index.ts` comments; `ExemplarLane.tsx:79`;
  `dashboards-frontend/src/lib/palette.ts`; `AboutHero.tsx` (drop blob + gradient chip).
- `backdrop-blur`: `CommandPalette.tsx:42`, `CodeEditor/CodeEditor.tsx:152`,
  `command-frontend/.../SearchDialog.tsx:209`, `dependency-frontend/.../DependencyMapPage.tsx`
  (7 sites), `canvas/SystemNode.tsx:85` -> opaque `bg-surface`.
- Violet literals: `api-docs-frontend/src/ApiDocsPage.tsx` (method colours -> neutral + mono; HTTP
  method colours are not status), `dependency-frontend` handle colour `bg-violet-400/60` ->
  `bg-link` (+ update `SystemNode.test.tsx:81-88`), `DependencyMapPage.tsx:655` legend.
- New lint rule `checkstack/porcelain-visual-rules` (`scripts/eslint-rules/porcelain-visual-rules.mjs`
  + test), `error` on `core/*-frontend/src`, `core/ui/src`, `plugins/*-frontend/src`, flags in
  class strings: `bg-gradient-*`, `from-*/via-*/to-*`, `shadow-[...]` arbitrary, `shadow-primary`,
  `backdrop-blur*`, `blur-*`, Tailwind palette colours (`(text|bg|border|fill|stroke|ring)-(red|green|
  blue|yellow|amber|orange|emerald|teal|cyan|sky|lime|rose|pink|slate|gray|zinc|neutral|stone|violet|
  purple|indigo|fuchsia)-\d+`), `aurora`, `uppercase` (with `allowedFiles` for e.g. kbd hints),
  `border-l-[2-8]`, and in TS string literals hex colours / `rgba(` outside an allow-list
  (`CodeEditor/editorTheme.ts`, `ColorPicker.tsx`). Ships at `warn` first, flipped to `error` once
  F7 (sweep) lands. Supersedes `no-inline-detail-card-chrome` (remove that rule and its
  `eslint.config.mjs:262-288` block once `DetailCard` is flattened).
- Docs: `performance.md` (2.7), theming page "Removed" note.
- Changeset: `@checkstack/ui` minor BREAKING (`AmbientBackground` removed), each touched frontend
  patch.

### F4. Reduce motion + appearance settings (M)

- `core/ui/src/components/PerformanceProvider.tsx`: remove FPS probe and toast; add
  `reduceMotion` alias; keep `isLowPower`, `toggleManualLowPower`; add `setManualLowPower(value)`.
  Tests: new `PerformanceProvider.logic.ts` + test (resolve from stored value + media query).
- `core/ui/src/components/ThemeProvider.tsx`: `forcedTheme?: ResolvedTheme` (kiosk). Test in
  `ThemeProvider.logic.test.ts`.
- `theme-common`: `AppearanceSchema`, `getAppearance`, `setAppearance` (with `meta.ai` as in 2.6),
  `getTheme`/`setTheme` marked `coveredBy`; `core/theme-common/src/ai-exposure.test.ts` updated.
- `theme-backend`: schema + new migration (generate), router + `router.test.ts`.
- `theme-frontend`: `AppearanceSettingsPage` registered into the Settings > Personal area (route/IA
  node owned by the settings section), `AppearanceSynchronizer`; remove `NavbarThemeToggle`,
  `NavbarPerformanceToggle`, `ThemeToggleMenuItem`, `PerformanceToggleMenuItem`,
  `DensityToggleMenuItem` (or reduce to one "Appearance" link). Update
  `theme-mode.logic.test.ts`, `core/e2e/tests/theme.spec.ts` (toggle location), `core/screenshots`
  keys.
- AI parity: `bun run check:ai-exposure`, `check:ai-surface`; short guidance not needed (simple
  settings) but tool descriptions must use "dark mode", "density", "compact", "reduce motion".
- Docs: new user-guide page `user-guide/settings/appearance.md` (or a section on the settings page
  the settings section creates), `performance.md`, docs-index regen.
- Changesets: `theme-common`, `theme-backend`, `theme-frontend`, `ui` minor (BREAKING: navbar
  toggles removed; low-power auto-detection removed).
- State and scale: preferences live in Postgres `user_theme_preference` (per user), identical on all
  pods; localStorage is only a first-paint cache.

### F5. Status model in `@checkstack/common` (S)

- New file `core/common/src/status.ts`:
  ```ts
  export const statusKindSchema = z.enum(["up", "degraded", "down", "maintenance", "nodata", "paused"]);
  export type StatusKind = z.infer<typeof statusKindSchema>;
  export const STATUS_RANK: Record<StatusKind, number>; // down 5, degraded 4, maintenance 3, nodata 2, paused 1, up 0
  export function worstStatus({ statuses }: { statuses: readonly StatusKind[] }): StatusKind | undefined;
  export function compareStatusWorstFirst({ a, b }: { a: StatusKind; b: StatusKind }): number;
  export const STATUS_WORD: Record<StatusKind, string>; // "Up", "Degraded", "Down", "Maintenance", "No data", "Paused"
  ```
- Domain mappers (each in its own `*-common`, pure, tested): `healthStatusToKind`
  (healthcheck-common), `publicStatusToKind` (status-page-common), `sloTierToKind` (slo-common; move
  `classifySloStatus` from slo-frontend to slo-common), `incidentSeverityToKind` (incident-common),
  `maintenanceStatusToKind`, `anomalyStateToKind`, `dependencyStateToKind`,
  `importantEventToKind` (logstream/metricstream/tracestream-common), `runStatusToKind`
  (automation-common), `dashboardStatusToKind` (dashboards-common), etc., one per row of 2.9.
- `catalog-common` `SystemSignal`: add optional `status?: StatusKind`; contributors in
  healthcheck/slo/incident/maintenance/anomaly/dependency/logstream/metricstream/tracestream-common
  set it. Backward compatible (optional). `system.issues` output schema
  (`core/ai-backend/src/tools/system-issues.ts`) adds `status` per signal.
- Tests: one `*.test.ts` per mapper (exhaustive over the zod enum via `Schema.options`), `worstStatus`
  table test.
- Docs: `developer-guide/frontend/extension-points.md` (SystemSignal.status), new reference page
  `developer-guide/frontend/status-model.md` with the 2.9 table; docs-index regen.
- Changesets: `@checkstack/common` minor, each `*-common` minor, `ai-backend` minor.
- AI parity: `system.issues` returns `status`; ai guidance for triage mentions the glyph words.

### F6. Core component restyle + new primitives in `@checkstack/ui` (L)

New components (all in `core/ui/src/components/status/` unless noted, exported from
`core/ui/src/index.ts`, each with a Storybook story under `core/ui/stories/status/` and a render
test):

| Component | Props (exact) | Notes |
|---|---|---|
| `StatusGlyph` | `{ status: StatusKind; size?: 8 \| 10 \| 12 \| 16; label?: string; className?: string }` | Pure CSS/SVG shapes from `R3Foundations` (square, half-filled square, rotated square, hatched square, dashed outline, two bars). `aria-hidden` unless `label` given (then `role="img"`). radius 0. Also `statusGlyphSvg({ status, size }): string` for the favicon. |
| `StatusBadge` | `{ status: StatusKind; label?: string; size?: "sm" \| "md"; className?: string }` | glyph + word (default `STATUS_WORD[status]`), text in `--status-x-text`, NO tinted background, 4px radius optional border. Back-compat: discriminated union also accepting the legacy `{ tone, icon, label }` props (renders the legacy icon chip, logs a dev deprecation warning) for one minor release; legacy renamed internally to `StatusIconChip`. |
| `HeartbeatStrip` | `{ buckets: ReadonlyArray<{ status: StatusKind; start: Date; end: Date; label?: string }>; height?: number; axis?: { ticks: ReadonlyArray<{ at: number; label: string }> } \| "auto"; ariaLabel: string; onBucketClick?: (index: number) => void; className?: string }` | tick per bucket: up 6px @55%, degraded 12px, down full (20px), maintenance full-height hatch, nodata 1px dot, paused 1px muted; 1px gap, `flex: 1 0 2px`; `HeartbeatAxis` sub-component (mono 12px muted, "−24h ... now"). Replaces `UptimeRibbon` (keep `UptimeRibbon` as a deprecated wrapper mapping `RibbonStatus` -> `StatusKind`). Pure layout logic in `HeartbeatStrip.logic.ts` (bucket heights, summary counts for aria). |
| `SloScale` | `{ remainingPercent: number \| null; status: StatusKind; ticks?: readonly number[] /* default [25,50,75] */; ariaLabel?: string }` | graduated ruler, 14px tall, bottom rule `--border-strong`, tick marks 10px, remaining bar 6px in STATUS colour (never accent). Replaces `RadialGauge` for SLOs. |
| `SystemChip` | `{ name: string; status?: StatusKind; environment?: string; href?: string; onNavigate?: (to: string) => void; size?: "sm" \| "md" }` | glyph + name (mono? no: system names are identifiers -> mono 13px) + muted env tag. |
| `FreshnessIndicator` | `{ mode: "live" \| "paused" \| "stale"; updatedAt?: Date; pausedAt?: Date; onToggle?: () => void }` | static 6px square (up colour when live, muted paused glyph when paused, degraded when stale), text "Live · updated 8s ago" / "Paused at 14:22"; uses `formatRelativeTime` from `core/ui/src/formatting/relativeTime.ts`; re-renders every 1s/10s via one shared ticker hook `useNow({ intervalMs })`. No pulse. |
| `KpiValue` | `{ value: string \| number; unit?: string; size?: "card" \| "kpi" \| "wall"; status?: StatusKind; className?: string }` | mono, `.numeric`, unit at 0.6em muted; status colours the number only together with a glyph. `StatTile` re-styled to compose it. |
| `CountPill` | `{ problems?: number; total?: number; variant?: "problem" \| "total"; ariaLabel?: string }` | "1/4" red outlined box (1px `--status-down` border + down text, mono 12px, 0 radius) when problems > 0, grey (muted text, `--border` outline) totals otherwise. Used by system tabs, nav, home groups. |
| `AppMark` (`core/ui/src/components/AppMark.tsx`) | `{ size?: number; status?: StatusKind; title?: string }` | ink square + notched check; with `status` degraded/down/maintenance renders the glyph variant. |
| `useDocumentStatusIcon` (`core/ui/src/hooks/useDocumentStatusIcon.ts`) | `({ status, titlePrefix }: { status: StatusKind \| undefined; titlePrefix?: string }) => void` | swaps favicon link to data-URI SVG; restores on unmount. |
| `useNow` (`core/ui/src/hooks/useNow.ts`) | `({ intervalMs }: { intervalMs: number }) => Date` | one shared interval per period. |

Existing component inventory and decision:

| Component (core/ui/src/components) | Consumers (files) | Decision | Changes |
|---|---|---|---|
| `Button.tsx` (+story) | 178 | restyle | `primary` = ink fill (`bg-primary` = ink), the ONE filled button per view; `secondary` = surface + `--border-strong` 1px; `outline` merges into `secondary` (alias); `ghost` = no border, `hover:bg-hover`; `destructive` = surface + down text + down border (filled red only inside a confirm dialog via `destructiveSolid`); `link` = `text-link underline-offset-2`. Sizes: `default` h-8 (32px) px-3 text-sm(13), `sm` h-7, `lg` h-9, `icon` size-8. Radius 4px. Focus `focusRing`. Lint/docs: "one filled ink button per view" is a review rule (not enforceable statically). |
| `Card.tsx` (+story) | 94 | restyle | `rounded-lg`(6px) `border border-border bg-card`, NO shadow; `CardHeader` p-3 px-4 (12/16), `CardTitle` 13px 700 sentence case, `CardDescription` muted 13px, `CardContent`/`CardFooter` px-4 pb-3. |
| `DetailCard.tsx` (+story) | 7 | restyle | `detailCardSurface` = flat card (border + surface, 6px), `elevated` variant removed (prop accepted, ignored). The 66 files that copy the old chrome switch to `<Card>`/`detailCardSurface` in F7. |
| `CollapsibleDetailCard.tsx` | 2 | restyle | flat; chevron rotate gated. |
| `StatusCard.tsx` | 0 | remove | dead; gradient. |
| `MetricTile.tsx` | 0 | remove | dead; replaced by `KpiValue`/`StatTile`. |
| `ActionCard.tsx` | 3 | restyle | flat card; mono only for ids. |
| `StrategyConfigCard.tsx` | 2 | restyle | drop `text-green-300`; flat. |
| `Badge.tsx` (+story) | 54 | restyle | 4px radius (not pill), 12px, 500; variants: `default` = inset bg + ink text, `outline` = border only, `secondary` alias of default; `success|warning|info|destructive` map to glyph+word (`StatusBadge`) or neutral - deprecate the coloured variants (keep rendering with status text colours + no fill). |
| `StatusBadge.tsx` | 24 | replace | see new `StatusBadge` (legacy props supported for one release as `StatusIconChip`). The `SystemStateBadgesSlot` fillers (`SystemHealthBadge`, `SystemSloBadge`, `SystemIncidentBadge`, `SystemMaintenanceBadge`, `SystemAnomalyBadge`, `DependencyBadge`) migrate to `CountPill`/glyph by the system-page section. |
| `StatusPill.tsx` (+story) | 19 | restyle -> thin wrapper | renders glyph + word, no tint, no dot, 4px radius; `tone` maps ok->up, warn->degraded, down->down, unknown->nodata, info->neutral. `neutral` tone unchanged (words). |
| `status-tone.ts` (+`StatusTone.stories.tsx`) | 39 (pillToneStyles) | restyle + deprecate | `pillToneStyles[t].tint/tintHover/accent` map to transparent/border (no tinted backgrounds, no left stripes); `text` uses `--status-x-text`; add `statusKindStyles: Record<StatusKind, { text, fill, border }>`; mark `pillToneStyles` deprecated in JSDoc. |
| `HealthBadge.tsx` | 3 | replace | with `StatusBadge` (`healthStatusToKind`). Remove export next minor. |
| `Tabs.tsx` (+test, story) | 16 | restyle | underline tabs: row with bottom `border-border`, active = ink text 700 + 2px `--link` underline, inactive muted; NO pill/filled active, no `shadow-primary`; `TabItem` gains `count?: { problems?: number; total?: number }` rendered via `CountPill`, `align?: "end"` (Settings pinned right), `href?` for link tabs (`role="tab"`). |
| `Page.tsx` `PageHeader` (+header test, story) | via PageLayout | restyle | breadcrumb row (from IA tree; navigation section supplies items), h1 26/32 700 sentence case, optional `status?: StatusKind` badge after the title, `meta?: ReactNode` muted line (owner, per-env status), `actions` right (secondary buttons + one primary); `icon` becomes OPTIONAL and is not rendered by default (no aurora icon); no gradient hairline. |
| `PageLayout.tsx` (+story) | 67 | restyle | passes `status`, `meta`, `tabs?: TabItem[]`; keeps `loading/allowed/fillHeight/maxWidth`; content gap 14-16px. |
| `SectionHeader.tsx` | 5 | restyle | 13px 700 heading + optional right link ("Health checks tab"), no `text-primary`. |
| `Breadcrumb.tsx` / `BackLink.tsx` | via PageHeader / 11 | restyle | muted 13px, separator "/", current ink; `BackLink` "Back to <origin>" link style. |
| `Table.tsx` | 2 | restyle | header row 12px muted 500 (sentence case, no uppercase), row height `var(--d-row)`, hairline `border-border` rows, hover `bg-hover`, selected `bg-selection`, numeric cells `.numeric text-right`. |
| `DataTable/*` (+story, docs) | 34 | restyle | same as Table; filter bar 32px controls; no rounded-lg wrapper shadow; sticky header opaque `bg-surface`. |
| `Dialog.tsx` / `ConfirmationModal.tsx` | 48 / 43 | restyle | floating layer: `bg-surface border rounded-lg shadow-float`, overlay `bg-ink/40` (no blur), title 16/22 700, footer: one primary right; destructive confirm uses `destructiveSolid`. Animations gated (already). |
| `Sheet.tsx` (+story) | 7 | restyle | drawer: `bg-surface border-l shadow-float`, no radius on the docked edge; used for preview drawers (systems section). |
| `Popover.tsx`, `Tooltip.tsx`, `Menu.tsx`, `Select.tsx`, `UserMenu.tsx`, `DateTimePicker.tsx` | 20/15/1/57/1/3 | restyle | `shadow-float`, 4px radius on items, menu group labels sentence case (drop `uppercase tracking-wider` in `Menu.tsx`). |
| `Input.tsx`, `Textarea.tsx`, `Checkbox.tsx`, `Toggle.tsx`, `Slider.tsx`, `Label.tsx`, `FormError.tsx`, `DurationInput.tsx`, `TimeOfDayInput.tsx`, `DateRangeFilter.tsx`, `EditableText.tsx`, `CopyableValue.tsx`, `TemplateInput*.tsx`, `TemplateValueInput.tsx`, `VariablePicker.tsx`, `SystemMultiSelect.tsx`, `LinksEditor.tsx`, `ColorPicker.tsx` | 89/18/26/24/2/94/10/2/1/6/0/7/0/5/2/4/3/0 | restyle | 32px height, 4px radius, `border-input` (3:1), `bg-surface`, focus ring cobalt, invalid = down border + `FormError` with down glyph; checkbox/toggle checked = ink (not violet); `TemplateValueInput` drop uppercase labels; values that are ids/times in mono. |
| `DynamicForm/*`, `PluginConfigForm.tsx`, `ScriptTestPanel.tsx` | 9/3/2 | restyle | inherit control styles; remove `bg-primary/5` fills, uppercase eyebrows, `shadow-lg` on dropdowns -> `shadow-float`. |
| `CodeEditor/*` | via export | restyle | drop backdrop-blur; Monaco theme uses ground/surface/ink; keep VS Code token colours (allow-listed). |
| `IDELayout/index.tsx` (+story) | 1 | restyle | tree nodes 34px rows, selected `bg-selection` + ink (no `border-l-2` stripe), issue count via `CountPill`, no uppercase headings. |
| `Accordion.tsx` | 10 | restyle | border-separated, chevron, no shadow. |
| `Alert.tsx` (+story) | 36 | restyle | flat surface + 1px border in status colour + glyph + text; no gradient, no left stripe, no tinted fill (or a 6% tint only inside surface; decide in review). Variants map to `StatusKind`/neutral. |
| `InstanceScopeBanner.tsx` | 2 | restyle | neutral inset band. |
| `Toast.tsx`, `ToastProvider.tsx` (+story) | 0 direct / provider | restyle | floating `shadow-float`, glyph + text, no coloured rgba glows (`Toast.tsx` 5 rgba shadows), no `border-l-4`. |
| `EmptyState.tsx`, `ListEmptyState.tsx`, `ErrorState.tsx`, `QueryErrorState.tsx`, `AccessDenied.tsx`, `NotFound.tsx` | 56/14/2/30/4/2 | restyle | no `bg-primary/10` circle icon chip; muted icon or none, sentence-case title, one action; `NotFound` drops `font-black` giant digits + favicon img -> `AppMark`. |
| `Skeleton.tsx`, `LoadingSpinner.tsx`, `Spinner.tsx` | 36/55/7 | restyle | inset fills, 4px radius; animations stay gated. |
| `Pagination.tsx`, `PaginatedList.tsx`, `RowActions.tsx`, `VirtualList.tsx`, `SplitPane.tsx`, `ReferencedItems.tsx` | 4/0/20/3/2/2 | restyle (light) | control sizes/radius; `RowActions` icon buttons 28px. |
| `NavItem.tsx` | 0 (sidebar uses own) | restyle or remove | navigation section decides; if kept: 34px rows, current = `bg-selection` + ink 700 + cobalt marker, never `shadow-lg`. |
| `CommandPalette.tsx`, `SearchShortcutHint.tsx` | 0/1 | restyle / possibly remove | `CommandPalette` has 0 consumers (command-frontend has its own `SearchDialog`); remove if confirmed dead. |
| `Stepper.tsx` | 2 | restyle | step indicators use glyphs per `StepStatus` mapping; ink for current. |
| `StatusUpdateTimeline.tsx` (+tests) | 2 | restyle | dots -> glyphs; neutral lifecycle words. |
| `SubscribeButton.tsx` | 0 | restyle | bell ring gated; secondary button. |
| `Markdown.tsx`, `MarkdownEditor.tsx` | 5/6 | restyle | blockquote `border-l-4` allowed inside prose (allow-list), links `text-link`, code inset. |
| `TerminalFeed.tsx` | 1 | restyle | replace hard-coded GitHub-dark hex + palette with tokens (ink-on-inset; dark scheme via `.dark` scope). |
| `AnimatedCounter.tsx`, `AnimatedNumber.tsx`, `hooks/useAnimatedNumber.ts` | 2/0 | keep (gated) / remove `AnimatedNumber` | `AnimatedNumber` dead + hard-codes `text-green-500`; delete. KPIs render via `KpiValue`. |
| `DynamicIcon.tsx`, `BrandIcon.tsx`, `iconRegistry.tsx` | 15/0 | keep | icons inherit `currentColor` (muted by default). |
| `AccessGate.tsx`, `DensityProvider.tsx`, `ThemeProvider.tsx`, `PerformanceProvider.tsx` | | keep (F4 changes) | |
| `AmbientBackground.tsx` | 1 | remove | F3. |
| `charts/TimeSeriesChart.tsx` (+test) | 7 | restyle | flat ink/cobalt line, flat 10% area, no aurora, p95 band muted. |
| `charts/RadialGauge.tsx` | 2 | replace | `SloScale` (slo) / `KpiValue` (dashboard-frontend `DashboardAllClear`, `FleetHealthHeader`). Remove after consumers migrate. |
| `charts/UptimeRibbon.tsx` | 3 | replace | `HeartbeatStrip`. |
| `charts/StatTile.tsx` | 7 | restyle | composes `KpiValue`, flat card, no tone-coloured value without glyph. |
| `charts/Sparkline.tsx`, `StackedTimeline.tsx`, `DistributionBar.tsx`, `CategoryRibbon.tsx`, `ChartCard.tsx`, `ChartTooltip.tsx`, `RequestWaterfall.tsx`, `TraceWaterfall.tsx` | 2/3/1/1/4/0/1/1 | restyle | chart tokens (2.8), no gradients (`ChartCard` 4), no uppercase, tooltips `shadow-float`. |

- Tests: render tests for every new component (glyph shape per status, heartbeat heights per status
  and aria summary, SloScale bar width/colour, CountPill variants, FreshnessIndicator text for
  live/paused, AppMark statuses, `useDocumentStatusIcon` swaps/restores the link), logic tests for
  `HeartbeatStrip.logic.ts`. Update existing tests: `Page.header.test.tsx`, `Tabs.test.tsx`,
  `StatusUpdateTimeline.dots.test.tsx`, `TimeSeriesChart.test.tsx`.
- Storybook: new "Foundations" MDX (tokens light/dark, type scale, glyphs, heartbeat, rules) mirroring
  `R3Foundations.dc.html`; stories for every new component; delete `AmbientBackground`, `MetricTile`,
  `StatusCard` stories; update `Introduction.mdx`.
- Docs: `theming.md`, new `status-model.md`, `healthcheck-charts.md` (heartbeat), `data-table.md`,
  `list-states.md` (empty state style), `dashboards.md` (palette/thresholds), docs-index regen.
- Changeset: `@checkstack/ui` minor (BREAKING list: StatusBadge semantics, HealthBadge/MetricTile/
  StatusCard/AnimatedNumber/RadialGauge/UptimeRibbon deprecated or removed, Tabs look, PageHeader
  icon optional/not rendered, Badge variant look).

### F7. Repo-wide visual sweep (L, parallelisable per package)

Mechanical per-package PRs (or one PR with per-package commits) to bring every plugin to zero lint
violations of `porcelain-visual-rules` (Appendix A lists every file):

- Replace the 66 hand-rolled detail-card chromes with `<Card>`/`detailCardSurface`.
- Remove `gradient` (80 files), arbitrary/coloured shadows (120 files), left-border stripes
  (81 files), `uppercase` eyebrows (66 files, keep in code/kbd only), palette colours (12 files),
  hex outside allow-list (frontend: `dependencyEdge.logic.ts`, `TerminalFeed.tsx`, `FormError`),
  `rounded-full` pills (review 119 files: keep avatars/spinners/dots only where a glyph is not
  appropriate; status dots become `StatusGlyph`).
- Replace domain status chips: every mapper in 2.9 now returns `StatusKind`; pills render via
  `StatusBadge`. Files: `healthcheck-frontend/src/components/HealthStatusPill.tsx`,
  `HealthCheckSparkline.tsx`, `systemHealthBadge.logic.ts`, `incident-frontend/src/utils/badges*.ts(x)`,
  `maintenance-frontend/src/utils/badges.tsx`, `anomaly-frontend/src/components/anomalyTone.logic.ts`,
  `dependency-frontend/src/components/statusPill.logic.ts`, `ImpactBadge.tsx`,
  `slo-frontend/src/components/sloDisplay.logic.ts`, `SloObjectiveCard.tsx`, `StreakCounter.tsx`
  (no flames palette), `AttributionChart.tsx`, `DowntimeTimeline.tsx`,
  `automation-frontend/src/pages/run-status-pill.tsx`, `RunDetailPage.tsx`,
  `gitops-frontend/src/components/statusTone.ts`, `providerSyncHealth.logic.ts`,
  `satellite-frontend/src/components/SatelliteStatusBadge.tsx`, `queue-frontend/src/components/jobDisplay.logic.ts`,
  `JobStatePill.tsx`, `integration-frontend/src/components/connectionStatus.logic.ts`,
  `notification-frontend/src/components/notificationDisplay.logic.ts`,
  `script-packages-frontend/src/pages/status-display.ts`, `pluginmanager-frontend/src/components/pluginDisplay.logic.ts`,
  `eventDisplay.logic.ts`, `announcement-frontend/src/components/StatusPill.tsx`,
  `secrets-frontend/src/components/secretToneStyles.ts`, `secretsDisplay.logic.ts`,
  `logstream-frontend/src/lib/severity-tone.ts`, `system-signals.logic.ts`,
  `metricstream-frontend/src/lib/event-visual.ts`, `tracestream-frontend/src/lib/event-visual.ts`,
  `linked-stream-signals.ts`, `status-page-frontend/src/renderers.tsx` (`STATUS` map),
  `utils/incidentStatusTone.ts`, `utils/maintenanceStatusTone.ts`, `utils/severityTone.ts`,
  `dashboard-frontend/src/components/problemToneStyles.ts`, `ProblemSystemCard.tsx`,
  `FleetHealthHeader.tsx`, `ai-frontend/src/components/tool-card-styles.ts`,
  `api-docs-frontend/src/apiDocsTone.ts`, `signal-frontend/src/useSignal.ts`.
- `dashboards-frontend/src/lib/palette.ts`, `thresholds.ts`, `visualizations/*` (BarGauge gradient ->
  segmented), `GaugeViz.tsx`, `StatViz.tsx`, `TimeSeriesViz.tsx` (chart tokens; `animate` respects
  reduce motion).
- Tests: existing logic tests updated for `StatusKind` outputs (e.g.
  `announcementStatus.logic.test.ts`, `sloDisplay.logic.test.ts`, `dependencyEdge.logic.test.ts`,
  `SystemNode.test.tsx`); flip `porcelain-visual-rules` to `error`.
- Changesets: patch per touched frontend; minor where a `*-common` mapper is added.
- AI parity: dashboards guidance (`dashboards.getBuildingBlocks` / building-dashboards guide) must
  describe threshold colours as up/degraded/down/neutral and bar gauge "segmented"; update the
  guidance text where it mentions "gradient" or "primary".

### F8. App mark, favicon, wordmark (S)

- Files: `core/ui/src/components/AppMark.tsx`, `core/ui/src/hooks/useDocumentStatusIcon.ts`,
  `core/frontend/public/favicon.svg`, `core/frontend/src/App.tsx` (mark + wordmark + mount
  `<WorstStatusFavicon />`), new `core/frontend/src/shell/WorstStatusFavicon.tsx` consuming the Home
  triage aggregate hook (owned by the Home section), `core/ui/src/components/NotFound.tsx`,
  `core/status-page-frontend/src/pages/PublicStatusPage.tsx` (favicon from overall `PublicStatus`,
  unless a custom `logoUrl`), `core/frontend/src/build/emit-public-html.ts` (default favicon).
- Tests: hook test (link swapped/restored, title prefix), favicon component test with mocked
  aggregate (worst of down+degraded = down; nodata only = mark).
- Docs: theming page "Mark and favicon".
- Changeset: `@checkstack/frontend`, `@checkstack/ui`, `@checkstack/status-page-frontend` minor.

### F9. Status page brand + email/notification chrome (M, optional for first wave)

- `PublicStatusPage.tsx:418`: brand colour must no longer set `--primary` (that is now ink and would
  colour the one filled button with the brand); map `brandColorHsl` to `--link` (links, focus) only,
  keep status colours untouched. Builder copy in `StatusPageBuilderPage.tsx:1157-1211` updated
  ("Link colour"). Schema field kept (stored data). AI: status-page guidance/tool descriptions
  mention brand colour = link colour.
- `core/backend-api/src/email-layout.ts`: Porcelain email chrome (ink header with mark, ground
  background, no grid pattern, cobalt links, ink CTA). `notification-strategy.ts:305`,
  `plugins/notification-smtp-backend/src/index.ts:60` defaults -> ink/cobalt; Slack colours
  (`plugins/notification-slack-backend/src/index.ts:93-95`) -> the status hexes (info -> neutral grey).
  Update their tests (`index.test.ts`).
- Changesets: `backend-api`, `notification-smtp-backend`, `notification-slack-backend`,
  `status-page-frontend` minor (visible output change).

### F10. Docs screenshots and visual baseline (S)

- Re-run `core/screenshots` after F7; ensure it sets `reduceMotion` and waits for fonts.
- Docs: no content change beyond regenerated images; docs-index not affected by images.

---

## 4. Cross-team dependencies

Lands first (others rely on it):

1. F1 tokens + preset and F2 fonts: every other section's mockup values (32px controls, 26/32 h1,
   ground/surface, cobalt link) assume these exist. Navigation, Home, System page, Signals, Settings
   and Wall sections should build on the new tokens, not on literals.
2. F5 `StatusKind` in `@checkstack/common` + domain mappers: Home triage (worst-first grouping, glyph
   per system), System page (status badge, outage banner, tab counts), Wall (tiles), Signals and
   Monitors sections all consume it. Home's backend aggregate should emit `StatusKind` (via
   `SystemSignal.status`).
3. F6 primitives: `StatusGlyph`, `StatusBadge`, `HeartbeatStrip`, `SloScale`, `SystemChip`,
   `FreshnessIndicator`, `KpiValue`, `CountPill`, restyled `Tabs` (with counts and right-pinned tab),
   `PageHeader` (breadcrumb/status/meta/actions), `Sheet` (preview drawer), `Table`/`DataTable`.

Relies on other sections:

- Navigation/shell section owns the new top bar, sidebar and `App.tsx` layout; F3 only strips the
  effects from the current shell so both can proceed. Coordinate on the `App.tsx` diff (same lines
  312-372). The breadcrumb ITEMS come from the IA tree (navigation section); `PageHeader` only
  renders them. `FreshnessIndicator` placement in the top bar is theirs.
- Settings section owns the Settings > Personal > Appearance route/IA node; F4 provides the page
  component and the `getAppearance`/`setAppearance` procedures.
- Home section owns the "worst status / triage aggregate" query; F8's favicon consumes it (fallback
  described in 2.11 until then).
- Wall section owns `?kiosk`; F4 provides `ThemeProvider forcedTheme` and `KpiValue size="wall"`.
- System page section migrates `SystemStateBadgesSlot` fillers from the legacy icon-chip
  `StatusBadge` to the new counts/badges.

Order: F1 -> F2 -> F3 -> F5 -> F6 -> (F4, F8 in parallel) -> F7 (per package, parallel with the
page sections) -> F9 -> F10.

---

## 5. Risks, migration and backwards compatibility

- Global visual shift via aliases: re-pointing `--primary`, `--info`, `--status-info`, the type scale
  and the shadow scale repaints every plugin at once, including third-party plugins built with
  `@checkstack/frontend/tailwind-preset`. Intentional, but it means "violet primary" fills in
  unmigrated code become ink fills (e.g. `bg-primary/10` icon chips become grey) and `text-primary`
  links become ink (not cobalt) until swept to `text-link`. 143 `text-primary` hits in 86 files must
  be triaged in F7 (links -> `text-link`, emphasis -> ink).
- Type scale override (`text-sm` 14 -> 13, `text-base` 16 -> 14) changes density of every page;
  `text-[Npx]` (134 hits) are unaffected and must be normalised by hand.
- `StatusBadge` name collision: new semantics with legacy props kept for one minor release (union
  props + dev warning). BREAKING note in the `@checkstack/ui` changeset; remove legacy in the next
  minor.
- Removed exports: `AmbientBackground` (BREAKING), `aurora` Tailwind colours (BREAKING for any
  plugin using `from-aurora-*`), `StatusCard`, `MetricTile`, `AnimatedNumber` (dead), later
  `HealthBadge`, `RadialGauge`, `UptimeRibbon` (deprecated first, wrappers kept one release).
- Stored data: dashboard `ThresholdColor` `info`/`primary` and BarGauge `displayMode: "gradient"`
  stay valid enum values (no migration), only their rendering changes. Status page
  `theme.brandColorHsl` stays valid; its meaning narrows to link colour (BREAKING note for
  status-page operators who relied on it filling buttons).
- Theme backend migration (density, reduce_motion) is additive with defaults; append-only rule
  applies. `getTheme`/`setTheme` remain for one release (`coveredBy`).
- Removing the FPS auto-probe: users currently auto-switched to low power keep the stored `true`
  (localStorage) and see reduce-motion; harmless.
- Fonts: self-hosting adds ~60-90 KB woff2 for 5 faces (latin subset); preload only 400/700 to keep
  first paint fast. Risk of FOUT; mitigated with metric-adjusted fallback.
- Lint rule rollout: `warn` until F7 done; flipping to `error` must not happen before every package
  is clean (CI would block unrelated PRs).
- Accessibility regressions: the brief's light degraded/maintenance values fail 4.5:1 as text; using
  them for text without the `-text` variants would ship an AA failure.
- Status word change "Unhealthy" -> "Down" is UI-only; API values, AI tool outputs and notification
  payloads keep `unhealthy`. Documentation must say both.
- No routes change in this section, so no redirects needed here.

---

## 6. Open questions for the maintainer

1. Accept the split `--status-x` (graphic) / `--status-x-text` (text) tokens with the darker light
   values `#9A5A00` (degraded) and `#666B73` (maintenance), and a separate `--input` border
   (`#85877F` / `#737980`) to meet WCAG 1.4.11, or keep the brief's exact hexes?
2. Worst-status ranking: is `maintenance` worse than `nodata`? Should `nodata` ever drive the favicon
   (proposal: no; mark shows for up/nodata/paused)?
3. Minor incidents: glyph `degraded` (problem) or neutral (no glyph)? Today they are blue `info`.
4. Log spikes and metric `scrape_failing`: degraded or down? Today spike is `error` (red).
5. Token naming: keep shadcn `accent` = neutral hover and introduce `link` for cobalt (proposed, safe
   for plugin authors), or repurpose `accent` = cobalt and migrate the 94 `bg-accent` hover uses to a
   new `hover` token?
6. Monaco / code blocks: use Atkinson Hyperlegible Mono in the editor too, or keep a programming font
   with ligature-free metrics (current system stack)?
7. Keep the `comfortable`/`compact` density pair with the values in 2.3, or drop density entirely
   now that the base is already compact (32px controls)?
8. Remove the low-power FPS auto-detection (proposed) and rename the setting "Reduce motion"?
9. Should density/reduce-motion be server-persisted (proposed, adds an AI-settable surface) or stay
   browser-local?
10. Email and Slack/SMTP chrome (F9): in scope for the Porcelain release or a follow-up?
11. `rounded-full`: allow for avatars only (mockup avatar is square "NE"), or keep circular avatars?
12. Legacy `StatusBadge` props: keep one release (proposed) or break immediately (BETA allows it)?

---

## Appendix A. File lists (generated by grep; `core/` prefix omitted; `(n)` = hits)

### A.1 gradient (excluding tests)

about-frontend/src/AboutHero.tsx(3), about-frontend/src/AboutPage.tsx(2), ai-frontend/src/components/tool-card-styles.ts(2), ai-frontend/src/pages/ChatPage.tsx(1), ai-frontend/src/pages/SkillsPage.tsx(1), announcement-frontend/src/components/AnnouncementStatSummary.tsx(1), announcement-frontend/src/components/DashboardAnnouncements.tsx(1), announcement-frontend/src/components/StatusAnnouncementsWidget.tsx(1), announcement-frontend/src/pages/AnnouncementManagePage.tsx(1), anomaly-frontend/src/components/AnomalySettingsForm.tsx(2), api-docs-frontend/src/ApiDocsPage.tsx(2), auth-frontend/src/components/AuthLandingCard.tsx(3), auth-frontend/src/components/RolesTab.tsx(1), auth-frontend/src/components/TeamsTab.tsx(1), auth-frontend/src/components/UsersTab.tsx(1), automation-frontend/src/pages/AutomationListPage.tsx(1), automation-frontend/src/pages/AutomationTemplatePickerPage.tsx(2), automation-frontend/src/pages/RunDetailPage.tsx(2), cache-frontend/src/components/CacheEntriesTable.tsx(1), cache-frontend/src/components/CacheRuntimeStats.tsx(1), catalog-frontend/src/components/SystemDetailPage.tsx(1), catalog-frontend/src/components/browse/CatalogGroupSection.tsx(1), command-frontend/src/components/NavbarSearch.tsx(2), command-frontend/src/components/SearchDialog.tsx(1), dashboard-frontend/src/components/DashboardAllClear.tsx(2), dashboard-frontend/src/components/FleetHealthHeader.tsx(1), dashboard-frontend/src/components/ProblemSystemCard.tsx(2), dashboard-frontend/src/components/problemToneStyles.ts(2), dashboards-common/src/visualization-options.ts(2), dashboards-frontend/src/visualizations/BarGaugeViz.tsx(2), dashboards-frontend/src/visualizations/option-editors.tsx(1), dependency-frontend/src/components/DependencyAlert.tsx(1), dependency-frontend/src/components/canvas/SystemNode.tsx(1), gitops-frontend/src/components/statusTone.ts(2), healthcheck-frontend/src/components/HealthCheckList.tsx(1), healthcheck-frontend/src/components/HealthCheckRunsTable.tsx(1), incident-frontend/src/pages/IncidentConfigPage.tsx(1), incident-frontend/src/pages/IncidentDetailPage.tsx(1), infrastructure-frontend/src/components/AccessDeniedCard.tsx(1), infrastructure-frontend/src/components/InfrastructureTabRail.tsx(1), integration-frontend/src/components/ProviderCard.tsx(3), integration-frontend/src/components/ProviderDocumentation.tsx(1), integration-frontend/src/pages/ProviderConnectionsPage.tsx(1), maintenance-frontend/src/components/DashboardUpcomingMaintenances.tsx(1), maintenance-frontend/src/pages/MaintenanceConfigPage.tsx(1), maintenance-frontend/src/pages/MaintenanceDetailPage.tsx(1), notification-frontend/src/components/UserChannelCard.tsx(1), notification-frontend/src/pages/DeliveryAttemptsPage.tsx(2), notification-frontend/src/pages/NotificationSubscriptionsPage.tsx(1), notification-frontend/src/pages/NotificationsPage.tsx(2), pluginmanager-frontend/src/pages/InstallPluginPage.tsx(1), pluginmanager-frontend/src/pages/InstalledPluginsPage.tsx(1), pluginmanager-frontend/src/pages/PluginEventsPage.tsx(1), queue-frontend/src/components/CountTile.tsx(1), queue-frontend/src/components/QueueRuntimePanel.tsx(1), satellite-frontend/src/components/FleetSummaryStrip.tsx(1), satellite-frontend/src/components/SatelliteMobileCard.tsx(2), script-packages-frontend/src/components/SummaryPanel.tsx(2), script-packages-frontend/src/components/SurfaceList.tsx(2), secrets-frontend/src/components/BackendConfigCard.tsx(1), secrets-frontend/src/components/SecretRow.tsx(1), secrets-frontend/src/components/SecretsInventorySummary.tsx(1), slo-frontend/src/components/SloObjectiveCard.tsx(1), slo-frontend/src/components/SloTrendChart.tsx(2), status-page-frontend/src/pages/PublicStatusPage.tsx(2), status-page-frontend/src/pages/StatusPagesListPage.tsx(1), status-page-frontend/src/renderers.tsx(1), tips-frontend/src/components/TipBanner.tsx(1), ui/src/components/Alert.tsx(2), ui/src/components/AmbientBackground.tsx(4), ui/src/components/DetailCard.tsx(3), ui/src/components/Page.tsx(7), ui/src/components/StatusCard.tsx(3), ui/src/components/charts/ChartCard.tsx(4), ui/src/components/charts/RadialGauge.tsx(8), ui/src/components/charts/TimeSeriesChart.tsx(10), ui/src/components/charts/index.ts(1), ui/src/themes.css(9), ui/stories/DetailCard.stories.tsx(1), ui/stories/StatusCard.stories.tsx(1)

### A.2 shadow classes

about-frontend/src/AboutHero.tsx(1), about-frontend/src/AboutPage.tsx(1), ai-frontend/src/components/tool-card-styles.ts(1), ai-frontend/src/pages/ChatPage.tsx(2), ai-frontend/src/pages/SkillsPage.tsx(3), announcement-frontend/src/components/AnnouncementStatSummary.tsx(1), announcement-frontend/src/components/DashboardAnnouncements.tsx(2), announcement-frontend/src/components/StatusAnnouncementsWidget.tsx(2), announcement-frontend/src/pages/AnnouncementManagePage.tsx(1), anomaly-frontend/src/components/AnomalyConfigPanel.tsx(1), anomaly-frontend/src/components/AnomalyFieldOverridesEditor.tsx(3), anomaly-frontend/src/components/AnomalySettingsForm.tsx(2), anomaly-frontend/src/components/AnomalyTemplatePanel.tsx(1), api-docs-frontend/src/ApiDocsPage.tsx(3), auth-frontend/src/components/AuthLandingCard.tsx(1), auth-frontend/src/components/RolesTab.tsx(2), auth-frontend/src/components/TeamsTab.tsx(2), auth-frontend/src/components/UsersTab.tsx(1), automation-backend/src/index.ts(1), automation-frontend/src/pages/AutomationListPage.tsx(2), automation-frontend/src/pages/AutomationTemplatePickerPage.tsx(3), automation-frontend/src/pages/RunDetailPage.tsx(1), backend-api/src/collector-strategy.ts(1), cache-frontend/src/components/CacheConfigTab.tsx(1), cache-frontend/src/components/CacheEntriesTable.tsx(1), cache-frontend/src/components/CacheRuntimeStats.tsx(1), catalog-frontend/src/components/SystemDetailPage.tsx(1), catalog-frontend/src/components/browse/CatalogGroupSection.tsx(1), catalog-frontend/src/components/browse/CatalogSystemRow.tsx(1), command-frontend/src/components/NavbarSearch.tsx(1), command-frontend/src/components/paletteChrome.ts(4), dashboard-frontend/src/components/DashboardAllClear.tsx(1), dashboard-frontend/src/components/FleetHealthHeader.tsx(1), dashboard-frontend/src/components/ProblemSystemCard.tsx(2), dashboards-frontend/src/components/DashboardCard.tsx(2), dashboards-frontend/src/components/DashboardPanel.tsx(2), dashboards-frontend/src/components/option-fields.tsx(1), dashboards-frontend/src/visualizations/TimeSeriesViz.tsx(1), dependency-frontend/src/components/DependencyAlert.tsx(1), dependency-frontend/src/components/DependencyMapPage.tsx(4), dependency-frontend/src/components/canvas/SystemNode.tsx(2), frontend/src/App.tsx(1), gitops-frontend/src/components/SecretList.tsx(1), gitops-frontend/src/components/statusTone.ts(2), healthcheck-frontend/src/components/HealthCheckList.tsx(1), healthcheck-frontend/src/components/HealthCheckRunsTable.tsx(1), healthcheck-frontend/src/components/editor/CollectorPicker.tsx(2), healthcheck-frontend/src/pages/StrategyPickerPage.tsx(2), incident-frontend/src/pages/IncidentConfigPage.tsx(1), incident-frontend/src/pages/IncidentDetailPage.tsx(1), infrastructure-frontend/src/components/AccessDeniedCard.tsx(1), infrastructure-frontend/src/components/InfrastructureTabRail.tsx(2), integration-frontend/src/components/ProviderCard.tsx(3), integration-frontend/src/components/ProviderDocumentation.tsx(1), integration-frontend/src/pages/ProviderConnectionsPage.tsx(1), maintenance-frontend/src/components/DashboardUpcomingMaintenances.tsx(2), maintenance-frontend/src/pages/MaintenanceConfigPage.tsx(1), maintenance-frontend/src/pages/MaintenanceDetailPage.tsx(1), notification-frontend/src/components/UserChannelCard.tsx(2), notification-frontend/src/pages/DeliveryAttemptsPage.tsx(2), notification-frontend/src/pages/NotificationSubscriptionsPage.tsx(2), notification-frontend/src/pages/NotificationsPage.tsx(3), pluginmanager-frontend/src/pages/InstallPluginPage.tsx(1), pluginmanager-frontend/src/pages/InstalledPluginsPage.tsx(2), pluginmanager-frontend/src/pages/PluginEventsPage.tsx(1), queue-frontend/src/components/CountTile.tsx(1), queue-frontend/src/components/QueueRuntimePanel.tsx(1), satellite-frontend/src/components/FleetSummaryStrip.tsx(1), satellite-frontend/src/components/SatelliteMobileCard.tsx(1), script-packages-frontend/src/components/SummaryPanel.tsx(1), secrets-frontend/src/components/BackendConfigCard.tsx(2), secrets-frontend/src/components/SecretRow.tsx(2), secrets-frontend/src/components/SecretsInventorySummary.tsx(1), slo-frontend/src/components/AchievementBadge.tsx(1), slo-frontend/src/components/SloObjectiveCard.tsx(3), slo-frontend/src/components/SloTrendChart.tsx(1), status-page-backend/src/custom-domain.ts(1), status-page-frontend/src/pages/PublicStatusPage.tsx(1), status-page-frontend/src/pages/StatusPagesListPage.tsx(2), status-page-frontend/src/renderer-map.ts(1), status-page-frontend/src/renderers.tsx(2), theme-frontend/src/components/ThemeModeSelector.tsx(1), tips-frontend/src/components/TipBanner.tsx(1), tracestream-backend/src/storage/postgres/system-links.ts(1), ui/src/components/Alert.tsx(1), ui/src/components/Card.tsx(1), ui/src/components/CommandPalette.tsx(4), ui/src/components/DateTimePicker.tsx(1), ui/src/components/DetailCard.tsx(4), ui/src/components/Dialog.tsx(1), ui/src/components/DynamicForm/DynamicOptionsField.tsx(1), ui/src/components/DynamicForm/FormField.tsx(2), ui/src/components/DynamicForm/MultiTypeEditorField.tsx(1), ui/src/components/MarkdownEditor.tsx(1), ui/src/components/NavItem.tsx(1), ui/src/components/Popover.tsx(1), ui/src/components/Select.tsx(1), ui/src/components/Sheet.tsx(1), ui/src/components/Slider.tsx(1), ui/src/components/StatusBadge.tsx(1), ui/src/components/StatusCard.tsx(2), ui/src/components/Tabs.tsx(2), ui/src/components/TemplateValueInput.tsx(1), ui/src/components/TerminalFeed.tsx(1), ui/src/components/Toast.tsx(6), ui/src/components/ToastProvider.tsx(1), ui/src/components/Toggle.tsx(1), ui/src/components/Tooltip.tsx(1), ui/src/components/charts/ChartCard.tsx(5), ui/src/components/charts/ChartTooltip.tsx(1), ui/stories/DetailCard.stories.tsx(1), ui/stories/Menu.stories.tsx(1)

### A.3 hand-rolled detail-card chrome (0_10px_30px_-14px / from-surface-2 to-surface)

about-frontend/src/AboutHero.tsx(2), about-frontend/src/AboutPage.tsx(2), ai-frontend/src/components/tool-card-styles.ts(2), ai-frontend/src/pages/ChatPage.tsx(1), ai-frontend/src/pages/SkillsPage.tsx(2), announcement-frontend/src/components/AnnouncementStatSummary.tsx(2), announcement-frontend/src/components/DashboardAnnouncements.tsx(2), announcement-frontend/src/components/StatusAnnouncementsWidget.tsx(3), announcement-frontend/src/pages/AnnouncementManagePage.tsx(2), anomaly-frontend/src/components/AnomalySettingsForm.tsx(2), api-docs-frontend/src/ApiDocsPage.tsx(4), auth-frontend/src/components/AuthLandingCard.tsx(2), auth-frontend/src/components/RolesTab.tsx(2), auth-frontend/src/components/TeamsTab.tsx(2), auth-frontend/src/components/UsersTab.tsx(2), automation-frontend/src/pages/AutomationListPage.tsx(2), automation-frontend/src/pages/AutomationTemplatePickerPage.tsx(4), automation-frontend/src/pages/RunDetailPage.tsx(3), cache-frontend/src/components/CacheEntriesTable.tsx(2), cache-frontend/src/components/CacheRuntimeStats.tsx(2), catalog-frontend/src/components/SystemDetailPage.tsx(2), catalog-frontend/src/components/browse/CatalogGroupSection.tsx(2), command-frontend/src/components/NavbarSearch.tsx(1), command-frontend/src/components/SearchDialog.tsx(1), dashboard-frontend/src/components/DashboardAllClear.tsx(2), dashboard-frontend/src/components/FleetHealthHeader.tsx(2), dashboard-frontend/src/components/ProblemSystemCard.tsx(2), dependency-frontend/src/components/DependencyAlert.tsx(2), dependency-frontend/src/components/canvas/SystemNode.tsx(2), gitops-frontend/src/components/statusTone.ts(2), healthcheck-frontend/src/components/HealthCheckList.tsx(2), healthcheck-frontend/src/components/HealthCheckRunsTable.tsx(2), incident-frontend/src/pages/IncidentConfigPage.tsx(2), incident-frontend/src/pages/IncidentDetailPage.tsx(2), infrastructure-frontend/src/components/AccessDeniedCard.tsx(2), infrastructure-frontend/src/components/InfrastructureTabRail.tsx(2), integration-frontend/src/components/ProviderCard.tsx(2), integration-frontend/src/components/ProviderDocumentation.tsx(2), integration-frontend/src/pages/ProviderConnectionsPage.tsx(2), maintenance-frontend/src/components/DashboardUpcomingMaintenances.tsx(2), maintenance-frontend/src/pages/MaintenanceConfigPage.tsx(2), maintenance-frontend/src/pages/MaintenanceDetailPage.tsx(2), notification-frontend/src/components/UserChannelCard.tsx(2), notification-frontend/src/pages/DeliveryAttemptsPage.tsx(4), notification-frontend/src/pages/NotificationSubscriptionsPage.tsx(2), notification-frontend/src/pages/NotificationsPage.tsx(4), pluginmanager-frontend/src/pages/InstallPluginPage.tsx(2), pluginmanager-frontend/src/pages/InstalledPluginsPage.tsx(2), pluginmanager-frontend/src/pages/PluginEventsPage.tsx(2), queue-frontend/src/components/CountTile.tsx(2), queue-frontend/src/components/QueueRuntimePanel.tsx(2), satellite-frontend/src/components/FleetSummaryStrip.tsx(2), satellite-frontend/src/components/SatelliteMobileCard.tsx(2), script-packages-frontend/src/components/SummaryPanel.tsx(2), script-packages-frontend/src/components/SurfaceList.tsx(1), secrets-frontend/src/components/BackendConfigCard.tsx(2), secrets-frontend/src/components/SecretRow.tsx(2), secrets-frontend/src/components/SecretsInventorySummary.tsx(2), slo-frontend/src/components/SloObjectiveCard.tsx(2), status-page-frontend/src/pages/PublicStatusPage.tsx(2), status-page-frontend/src/pages/StatusPagesListPage.tsx(2), status-page-frontend/src/renderers.tsx(3), tips-frontend/src/components/TipBanner.tsx(2), ui/src/components/Alert.tsx(1), ui/src/components/DetailCard.tsx(3), ui/src/components/charts/ChartCard.tsx(2)

### A.4 animate-*

ai-frontend/src/pages/ChatPage.tsx(2), announcement-frontend/src/components/AnnouncementStatSummary.tsx(1), announcement-frontend/src/components/DashboardAnnouncements.tsx(2), auth-frontend/src/components/LoginPage.tsx(5), auth-frontend/src/components/OnboardingPage.tsx(3), auth-frontend/src/components/ProfilePage.tsx(3), auth-frontend/src/components/RegisterPage.tsx(4), auth-frontend/src/components/StrategiesTab.tsx(1), command-frontend/src/components/PaletteEmptyState.tsx(1), dashboards-frontend/src/components/TimeControls.tsx(1), dependency-frontend/src/components/DependencyMapPage.tsx(1), dependency-frontend/src/components/canvas/SystemNode.tsx(1), frontend/src/App.tsx(1), gitops-frontend/src/components/ProvenanceStatus.tsx(1), gitops-frontend/src/pages/KindRegistryPage.tsx(1), maintenance-frontend/src/components/DashboardUpcomingMaintenances.tsx(1), notification-frontend/src/components/NotificationBell.tsx(1), script-packages-frontend/src/pages/ScriptPackagesSettingsPage.tsx(3), secrets-frontend/src/components/SecretsInventorySummary.tsx(1), slo-frontend/src/components/DowntimeTimeline.tsx(1), slo-frontend/src/components/StreakCounter.tsx(1), status-page-frontend/src/pages/PublicStatusPage.tsx(1), ui/src/components/Accordion.tsx(2), ui/src/components/Dialog.tsx(2), ui/src/components/LoadingSpinner.tsx(1), ui/src/components/NavItem.tsx(1), ui/src/components/Popover.tsx(2), ui/src/components/ScriptTestPanel.tsx(1), ui/src/components/Select.tsx(2), ui/src/components/Sheet.tsx(2), ui/src/components/Skeleton.tsx(1), ui/src/components/Spinner.tsx(2), ui/src/components/SubscribeButton.tsx(2), ui/src/components/Tabs.tsx(1), ui/src/components/TerminalFeed.tsx(2), ui/src/components/Toast.tsx(1), ui/src/components/Tooltip.tsx(2), ui/src/components/charts/DistributionBar.tsx(1), ui/src/components/charts/StackedTimeline.tsx(1), ui/src/components/charts/StatTile.tsx(1), ui/src/components/overlayAnimation.ts(3), ui/src/themes.css(1)

### A.5 blur / backdrop-blur

about-frontend/src/AboutHero.tsx(1), command-frontend/src/components/SearchDialog.tsx(1), dependency-frontend/src/components/DependencyMapPage.tsx(7), dependency-frontend/src/components/canvas/SystemNode.tsx(1), frontend/src/App.tsx(1), ui/src/components/CodeEditor/CodeEditor.tsx(1), ui/src/components/CommandPalette.tsx(1), ui/src/components/NotFound.tsx(1), ui/src/themes.css(1)

### A.6 left-border stripes (border-l-N, .accent)

ai-frontend/src/components/AppliedCardView.tsx(2), ai-frontend/src/components/ConfirmCardView.tsx(2), ai-frontend/src/components/tool-card-styles.ts(2), ai-frontend/src/pages/ChatPage.tsx(1), announcement-frontend/src/components/AnnouncementStatSummary.tsx(1), announcement-frontend/src/components/DashboardAnnouncements.tsx(2), announcement-frontend/src/components/StatusAnnouncementsWidget.tsx(1), announcement-frontend/src/pages/AnnouncementManagePage.tsx(1), anomaly-frontend/src/components/SystemAnomalyWidget.tsx(2), anomaly-frontend/src/components/anomalyTone.logic.ts(1), api-docs-frontend/src/ApiDocsPage.tsx(2), api-docs-frontend/src/apiDocsStatus.logic.ts(1), api-docs-frontend/src/apiDocsTone.ts(1), auth-frontend/src/components/TeamsTab.tsx(1), automation-frontend/src/pages/RunDetailPage.tsx(2), catalog-frontend/src/components/browse/CatalogGroupSection.tsx(1), catalog-frontend/src/components/browse/healthRollup.logic.ts(1), command-frontend/src/components/SearchResultRow.tsx(2), dashboard-frontend/src/components/ProblemSystemCard.tsx(2), dashboard-frontend/src/components/problemToneStyles.ts(2), dashboards-frontend/src/visualizations/StatusViz.tsx(1), dependency-frontend/src/components/DependencyAlert.tsx(3), dependency-frontend/src/components/DependencyEditor.tsx(2), dependency-frontend/src/components/canvas/SystemNode.tsx(3), dependency-frontend/src/components/statusPill.logic.ts(1), gitops-frontend/src/components/ProvenanceStatus.tsx(3), gitops-frontend/src/components/providerSyncHealth.logic.ts(1), healthcheck-frontend/src/components/HealthCheckList.tsx(2), healthcheck-frontend/src/components/HealthCheckOverviewRow.tsx(3), healthcheck-frontend/src/components/HealthCheckRunsTable.tsx(4), healthcheck-frontend/src/components/RunHistoryList.tsx(1), healthcheck-frontend/src/components/assignments/AssignmentTreeSection.tsx(1), healthcheck-frontend/src/components/editor/EditorTree.tsx(1), incident-frontend/src/components/SystemIncidentPanel.tsx(1), incident-frontend/src/pages/IncidentDetailPage.tsx(2), incident-frontend/src/utils/badges.logic.ts(3), incident-frontend/src/utils/badges.tsx(1), integration-frontend/src/components/ProviderCard.tsx(2), integration-frontend/src/components/connectionStatus.logic.ts(1), maintenance-frontend/src/components/DashboardUpcomingMaintenances.tsx(1), maintenance-frontend/src/components/SystemMaintenancePanel.tsx(1), maintenance-frontend/src/pages/MaintenanceDetailPage.tsx(1), maintenance-frontend/src/utils/badges.tsx(3), notification-frontend/src/components/CollapsedGroupTimeline.tsx(1), notification-frontend/src/components/NotificationBell.tsx(2), notification-frontend/src/components/UserChannelCard.tsx(1), notification-frontend/src/components/notificationDisplay.logic.ts(2), notification-frontend/src/pages/NotificationsPage.tsx(2), pluginmanager-frontend/src/components/eventDisplay.logic.ts(1), pluginmanager-frontend/src/components/pluginDisplay.logic.ts(1), pluginmanager-frontend/src/pages/InstalledPluginsPage.tsx(1), pluginmanager-frontend/src/pages/PluginEventsPage.tsx(2), queue-frontend/src/components/CountTile.tsx(3), queue-frontend/src/components/jobDisplay.logic.ts(1), satellite-frontend/src/components/FleetSummaryStrip.tsx(2), satellite-frontend/src/components/SatelliteMobileCard.tsx(2), script-packages-frontend/src/components/SummaryPanel.tsx(3), secrets-frontend/src/components/BackendConfigCard.tsx(3), secrets-frontend/src/components/SecretRow.tsx(2), secrets-frontend/src/components/secretToneStyles.ts(1), secrets-frontend/src/components/secretsDisplay.logic.ts(1), slo-frontend/src/components/SloObjectiveCard.tsx(3), status-page-frontend/src/pages/PublicStatusPage.tsx(1), status-page-frontend/src/renderers.tsx(2), status-page-frontend/src/utils/severityTone.ts(1), tips-frontend/src/components/TipBanner.tsx(1), ui/src/components/Alert.tsx(2), ui/src/components/IDELayout/index.tsx(2), ui/src/components/Markdown.tsx(1), ui/src/components/Toast.tsx(5), ui/src/components/status-tone.ts(2), ui/stories/StatusTone.stories.tsx(2)

### A.7 uppercase

ai-frontend/src/components/AppliedCardView.tsx(2), ai-frontend/src/components/ConfirmCardView.tsx(1), announcement-frontend/src/components/StatusAnnouncementsWidget.tsx(1), anomaly-frontend/src/components/AnomalyFieldOverridesEditor.tsx(12), api-docs-frontend/src/ApiDocsPage.tsx(1), auth-common/src/schemas.ts(4), auth-frontend/src/components/ChangePasswordPage.tsx(1), auth-frontend/src/components/CreateUserDialog.tsx(1), auth-frontend/src/components/LoginPage.tsx(1), auth-frontend/src/components/RegisterPage.tsx(2), auth-frontend/src/components/ResetPasswordPage.tsx(1), auth-frontend/src/components/ResourceManagedBy.tsx(1), automation-common/src/shell-env.ts(1), automation-frontend/src/editor/ActionEditor.tsx(3), automation-frontend/src/editor/AddActionDialog.tsx(1), automation-frontend/src/editor/AddConditionDialog.tsx(1), automation-frontend/src/editor/AddTriggerDialog.tsx(1), automation-frontend/src/editor/ItemPicker.tsx(1), automation-frontend/src/editor/action-leaf-cards.tsx(1), backend-api/src/email-layout.ts(2), backend-api/src/encryption.ts(1), cache-frontend/src/components/CacheEntriesTable.tsx(2), catalog-frontend/src/components/SystemDetailPage.tsx(9), catalog-frontend/src/components/browse/CatalogGroupSection.tsx(1), command-frontend/src/components/SearchDialog.tsx(1), dashboard-frontend/src/components/DashboardAllClear.tsx(1), dashboards-frontend/src/components/TimeControls.tsx(1), dashboards-frontend/src/components/option-fields.tsx(1), dashboards-frontend/src/visualizations/LayoutViz.tsx(1), dashboards-frontend/src/visualizations/LogsViz.tsx(1), dashboards-frontend/src/visualizations/TimeSeriesViz.tsx(1), dependency-frontend/src/components/DependencyMapPage.tsx(2), dependency-frontend/src/components/SystemDependenciesPanel.tsx(2), e2e/tests/apidocs.spec.ts(1), e2e/tests/profile.spec.ts(1), e2e/tests/status-page-event-rendering.spec.ts(2), frontend/src/components/Sidebar.tsx(1), healthcheck-frontend/src/components/HealthCheckOverviewRow.tsx(1), healthcheck-frontend/src/components/editor/CollectorPicker.tsx(2), healthcheck-frontend/src/pages/StrategyPickerPage.tsx(1), incident-frontend/src/pages/IncidentDetailPage.tsx(1), integration-frontend/src/components/ProviderDocumentation.tsx(2), logstream-backend/src/api/service.ts(1), metricstream-frontend/src/components/MetricDetail.tsx(2), status-page-frontend/src/components/UpdatesTimeline.tsx(1), status-page-frontend/src/renderers.tsx(3), tracestream-frontend/src/components/SpanDetailPanel.tsx(3), ui/src/components/CodeEditor/scriptContext.ts(1), ui/src/components/IDELayout/index.tsx(1), ui/src/components/Menu.tsx(1), ui/src/components/ScriptTestPanel.tsx(4), ui/src/components/TemplateValueInput.tsx(1), ui/src/components/charts/RequestWaterfall.tsx(1), ui/src/components/charts/TraceWaterfall.tsx(2), plugins/healthcheck-script-backend/src/shell-env.ts(1), plugins/integration-script-backend/src/automations.ts(1)

### A.8 Tailwind palette colours

api-docs-frontend/src/ApiDocsPage.tsx(27), dependency-frontend/src/components/DependencyMapPage.tsx(6), dependency-frontend/src/components/canvas/SystemNode.tsx(2), signal-frontend/src/useSignal.ts(2), slo-frontend/src/components/AttributionChart.tsx(2), slo-frontend/src/components/DowntimeTimeline.tsx(2), slo-frontend/src/components/StreakCounter.tsx(3), ui/src/components/AnimatedNumber.tsx(1), ui/src/components/StrategyConfigCard.tsx(1), ui/src/components/TerminalFeed.tsx(15)

### A.9 aurora

about-frontend/src/AboutHero.tsx(3), dashboards-frontend/src/lib/palette.ts(3), healthcheck-frontend/src/components/HealthCheckLatencyChart.tsx(1), metricstream-frontend/src/components/ExemplarLane.tsx(1), secrets-frontend/src/components/SecretsInventorySummary.tsx(1), ui/src/components/AmbientBackground.tsx(9), ui/src/components/Page.tsx(15), ui/src/components/charts/RadialGauge.tsx(6), ui/src/components/charts/TimeSeriesChart.tsx(11), ui/src/components/charts/index.ts(1), ui/src/themes.css(17), ui/stories/AmbientBackground.stories.tsx(1)

### A.10 hex literals in frontend/ui packages

dependency-frontend/src/components/canvas/dependencyEdge.logic.ts(3), ui/src/components/CodeEditor/editorTheme.ts(4), ui/src/components/ColorPicker.tsx(3), ui/src/components/DynamicForm/FormField.tsx(1), ui/src/components/TerminalFeed.tsx(2), ui/stories/ColorPicker.stories.tsx(1)

### A.11 text-primary (links vs emphasis triage)

about-frontend/src/AboutHero.tsx(1), about-frontend/src/AboutPage.tsx(2), about-frontend/src/pluginTypeChip.logic.ts(1), ai-frontend/src/pages/ChatPage.tsx(6), ai-frontend/src/pages/SkillsPage.tsx(2), anomaly-frontend/src/components/AnomalyConfigPanel.tsx(1), anomaly-frontend/src/components/AnomalyFieldOverridesEditor.tsx(1), anomaly-frontend/src/components/AnomalyTemplatePanel.tsx(1), api-docs-frontend/src/ApiDocsPage.tsx(1), auth-frontend/src/components/ChangePasswordPage.tsx(2), auth-frontend/src/components/ForgotPasswordPage.tsx(3), auth-frontend/src/components/LoginPage.tsx(3), auth-frontend/src/components/OAuthConsentPage.tsx(1), auth-frontend/src/components/OnboardingPage.tsx(1), auth-frontend/src/components/ProfilePage.tsx(1), auth-frontend/src/components/RegisterPage.tsx(6), auth-frontend/src/components/ResetPasswordPage.tsx(3), auth-frontend/src/components/RolesTab.tsx(1), automation-frontend/src/pages/AutomationTemplatePickerPage.tsx(3), automation-frontend/src/pages/RunDetailPage.tsx(2), catalog-frontend/src/components/SystemDetailPage.tsx(2), catalog-frontend/src/components/SystemEditor.tsx(1), command-frontend/src/components/SearchResultRow.tsx(1), dashboard-frontend/src/components/DashboardSystemHealthSection.tsx(1), dashboard-frontend/src/components/GettingStartedChecklist.tsx(2), dashboard-frontend/src/components/ProblemSystemCard.tsx(1), dashboards-frontend/src/components/DashboardCard.tsx(2), dashboards-frontend/src/components/PanelEditor.tsx(2), dashboards-frontend/src/components/SharingSection.tsx(1), dashboards-frontend/src/components/TimeControls.tsx(3), dashboards-frontend/src/components/WidgetPanel.tsx(1), dashboards-frontend/src/components/WidgetPickerDialog.tsx(1), dependency-frontend/src/components/DependencyEditor.tsx(4), frontend/src/App.tsx(1), frontend/src/components/InstanceNamespaceBanner.tsx(1), frontend/src/components/Sidebar.tsx(1), gitops-frontend/src/components/GitOpsLockBanner.tsx(2), gitops-frontend/src/components/GitOpsSourceBadge.tsx(3), healthcheck-frontend/src/components/HealthCheckDrawer.tsx(4), healthcheck-frontend/src/components/assignments/AssignToSystemPanel.tsx(1), healthcheck-frontend/src/components/assignments/AssignmentTreeSection.tsx(2), healthcheck-frontend/src/components/assignments/GeneralPanel.tsx(1), healthcheck-frontend/src/components/editor/EditorTree.tsx(1), healthcheck-frontend/src/pages/StrategyPickerPage.tsx(1), incident-frontend/src/components/IncidentEditor.tsx(1), incident-frontend/src/pages/IncidentDetailPage.tsx(1), infrastructure-frontend/src/components/InfrastructureTabRail.tsx(1), integration-frontend/src/components/ProviderCard.tsx(2), integration-frontend/src/components/ProviderDocumentation.tsx(1), integration-frontend/src/pages/ProviderConnectionsPage.tsx(2), logstream-frontend/src/components/CorrelatedLogs.tsx(1), logstream-frontend/src/components/LogEventRow.tsx(1), logstream-frontend/src/components/PatternBuilderDialog.tsx(1), logstream-frontend/src/components/PatternTemplate.tsx(1), maintenance-frontend/src/components/MaintenanceEditor.tsx(1), maintenance-frontend/src/pages/MaintenanceDetailPage.tsx(1), notification-frontend/src/components/NotificationBell.tsx(2), notification-frontend/src/pages/NotificationsPage.tsx(2), slo-frontend/src/components/SloTrendChart.tsx(1), slo-frontend/src/pages/SloOverviewPage.tsx(2), status-page-frontend/src/pages/PublicStatusPage.tsx(1), status-page-frontend/src/pages/StatusPageBuilderPage.tsx(4), status-page-frontend/src/renderers.tsx(4), theme-frontend/src/components/DensityToggleMenuItem.tsx(1), theme-frontend/src/components/NavbarPerformanceToggle.tsx(1), theme-frontend/src/components/PerformanceToggleMenuItem.tsx(1), tracestream-frontend/src/components/StreamSettingsForm.tsx(1), tracestream-frontend/src/components/tabs/TracesTab.tsx(1), ui/src/components/Badge.tsx(1), ui/src/components/Button.tsx(2), ui/src/components/Checkbox.tsx(1), ui/src/components/DateTimePicker.tsx(2), ui/src/components/EmptyState.tsx(1), ui/src/components/IDELayout/index.tsx(1), ui/src/components/LinksEditor.tsx(1), ui/src/components/Markdown.tsx(2), ui/src/components/NotFound.tsx(1), ui/src/components/SectionHeader.tsx(1), ui/src/components/StatusCard.tsx(5), ui/src/components/Stepper.tsx(2), ui/src/components/SubscribeButton.tsx(1), ui/src/components/Tabs.tsx(1), ui/src/components/Tooltip.tsx(1), ui/src/components/UserMenu.tsx(1), ui/stories/DynamicIcon.stories.tsx(1)

## Appendix B. Contrast script

`/private/tmp/claude-501/s/689765543726/scratchpad/plan/f01/contrast.mjs` (WCAG 2.x relative
luminance, run with `node`). Reproduce the ratios in 2.10 or test candidate values.
