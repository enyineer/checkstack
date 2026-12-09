# Charts review

Scope: every chart primitive in `@checkstack/ui`, the automatic health-check charts, the dashboard chart panels, the SLO/metric/log/trace charts and their stories.

## 1. Inventory

| Component | File | Where used | Chart type | Story |
|---|---|---|---|---|
| `TimeSeriesChart` | `core/ui/src/components/charts/TimeSeriesChart.tsx` | health-check auto tiles (expanded number tile), `HealthCheckLatencyChart`, SLO trend, log pattern occurrences, metric quick chart, metrics signals tab | line + flat area, optional dashed 2nd line, band, reference line | y |
| `Sparkline` | `charts/Sparkline.tsx` | `StatTile` footers, dashboard `StatViz`, trace `OpBucketsSparkline`, `HealthCheckSparkline` | word-sized line | y |
| `StackedTimeline` | `charts/StackedTimeline.tsx` | assertion tiles, `HealthCheckDrawer`, log severity (overview + signals) | stacked status bars per bucket | y |
| `DistributionBar` | `charts/DistributionBar.tsx` | auto tiles (`x-chart-type: bar` / `pie`) | single stacked horizontal bar + legend | y |
| `CategoryRibbon` | `charts/CategoryRibbon.tsx` | auto tiles (`x-chart-type: text`) | categorical strip | y |
| `StatTile` | `charts/StatTile.tsx` | auto tiles, single-run grid, satellite fleet strip, log/metric/trace overview tabs | KPI tile + sparkline/ribbon, expandable | y |
| `ChartCard` | `charts/ChartCard.tsx` | health drawer, log/metric overview + signals tabs | card chrome | y |
| `ChartTooltip` | `charts/ChartTooltip.tsx` | inside TimeSeriesChart, StackedTimeline, DistributionBar | tooltip | y |
| `RequestWaterfall` | `charts/RequestWaterfall.tsx` | `ExpandedResultView` (HTTP timing) | phase waterfall | y |
| `TraceWaterfall` | `charts/TraceWaterfall.tsx` | `TraceView` | span waterfall | y |
| `HeartbeatStrip` | `core/ui/src/components/status/HeartbeatStrip.tsx` | auto tiles (boolean), system checks card, check sparkline, triage wall | status-as-tick-height strip | y |
| `GraduatedScale` / `SloScale` | `status/GraduatedScale.tsx`, `SloScale.tsx` | auto tiles (gauge), single-run grid, SLO panel + list | linear 0-100 ruler | y |
| `KpiValue` | `status/KpiValue.tsx` | tiles, wall, notifications, cache, queue, satellite, gitops | number | y |
| `SloTrendChart` | `core/slo-frontend/src/components/SloTrendChart.tsx` | SLO detail page | availability trend + target line | y (new) |
| `AttributionChart`, `ErrorBudgetBar`, `DowntimeTimeline` | `core/slo-frontend/src/components/` | SLO detail | div-based bars / timeline | covered by the SLO page, no chart library |
| `TimeSeriesViz` | `core/dashboards-frontend/src/visualizations/TimeSeriesViz.tsx` | dashboard panels (Recharts: line/area/bars, stacked, thresholds, drag-zoom, value legend) | multi-series time series | y (new) |
| `GaugeViz`, `BarGaugeViz`, `StatViz` | same folder | dashboard panels | arc gauge, segmented bars, stat + sparkline | y (new) |
| `ExemplarLane` | `core/metricstream-frontend/src/components/ExemplarLane.tsx` | metric charts (trace jump-off markers) | marker lane | no: needs routing + trace API context, exercised through the metric chart pages |
| Auto health-check tiles | `core/healthcheck-frontend/src/auto-charts/AutoChartGrid.tsx` + `tile-model.logic.ts` | health-check drawer, history detail | one tile per `x-chart-type` (see below) | y (new) |

Automatic chart kinds (`x-chart-type`, `core/common/src/chart-types.ts` -> `chartTypeToKind`):

| `x-chart-type` | Tile | Footer / expanded chart | Story |
|---|---|---|---|
| `line`, `counter` | number | Sparkline / `TimeSeriesChart` (+ Expected band) | `AllChartTypes`, `NumberUnitsAndMagnitudes` |
| `gauge` | gauge | `KpiValue` + `GraduatedScale` | `GaugeEdges` |
| `bar`, `pie` | distribution | `DistributionBar` (a pie annotation never renders a pie) | `DistributionEdges` |
| `boolean` | boolean | `HeartbeatStrip` | `BooleanAndCategoryHistory` |
| `text` | category | `CategoryRibbon` | `BooleanAndCategoryHistory` |
| `status` | status | summary only | `AllChartTypes` |
| assertions | pass-rate tile | `StackedTimeline` | `AssertionTiles` |

The two stacks: everything is the token-driven SVG kit in `@checkstack/ui`, except the dashboard `TimeSeriesViz`, which still uses Recharts (it is a different product surface with a value legend, drag-to-zoom and thresholds).

## 2. What changed

Review criteria applied to every chart: chart type fits the data, axis ticks and units, time axis, tooltips, legend rules, tokens, contrast, clipping, responsiveness, empty/single/zero/gap states, many points, motion and low-power.

Fixed (with tests):

1. **`TimeSeriesChart` had no x axis and arbitrary y ticks** (147ms / 221ms / 285ms). New `niceTicks` (1/2/5 steps, domain extends to the first/last tick, flat range expands, integer mode) and `timeTicks` (round local times, date labels at midnight, count follows width). `chart-axis.ts`, 17 tests.
2. **Negative data was clipped** by `zeroFloor` (`clampMinToZero`). Zero is now only added to the range.
3. **Single sample / isolated points drew nothing.** Isolated points render as dots (`TimeSeriesChart` circles, `Sparkline` zero-length round-cap segment).
4. **Two series without a legend.** `TimeSeriesChart` shows a legend only when there is a second series. `StackedTimeline` gains a legend of the layers present (colour alone no longer carries the meaning); `showLegend` turns it off.
5. **Unit formatting.** New `formatMetricUnitValue` (`core/ui/src/formatting/metric-unit.ts`, 9 tests): ms/s scale to us/ms/s/min/h/d, bytes in 1024 steps, percentages near 100 keep two decimals (99.95% is not "100%"), UCUM `1` / `{request}` units vanish, big counts compact. Used by health-check tiles (`formatMetricValue` delegates; "125000ms" now reads "2.1min", "3221225472bytes" reads "3 GB"), the latency chart, metric charts (unit from the metric name) and log pattern chart.
6. **Tooltip precision.** `formatTooltipY` lets the tooltip be more precise than the axis (SLO: 99.99% ticks, 99.987% tooltip).
7. **`Sparkline` stroke width** was multiplied by `100/height` under `non-scaling-stroke`, drawing ~5px lines on a 28px sparkline. Now the requested width in screen pixels.
8. **SLO trend** moved off Recharts (monotone spline that can overshoot, gradient fill, hard-coded "need 2 snapshots") onto the shared chart: straight segments, flat tint, target reference line, no zero floor (a 99.2-99.9% series no longer flattens against the top). `recharts` dropped from `slo-frontend`. Pure `toTrendSeries` helper tested.
9. **Dashboard time series** used `type="monotone"` (splines, can dip below zero for non-negative data); now `linear`. Its scrollable legend was not keyboard reachable (axe `scrollable-region-focusable`, found by the new many-series story); it is now a focusable labelled group.
10. **`StackedTimeline` tooltip** for day buckets read "Jun 15, 00:00 - 00:00"; now dates only (`formatBucketSpan`, tested, also handles buckets crossing midnight).
11. Storybook: edge-case stories for every chart above (empty, single point, all zero, flat, gaps/nulls, huge and tiny values, negative values, thousands of points, many categories, long labels, narrow container, light + dark, `isLowPower` through `LowPowerScope`). Storybook now also loads `core/*-frontend/stories` (see section 4). All 172 chart-related stories (344 light/dark renders) render and pass axe (`storybook:test` filters `charts-`, `status-`, `health-checks-`, `slo-`, `dashboards-`).
12. `TileGrid` (presentational part of `AutoChartGrid`) is exported as `AutoTileGrid` so the automatic charts can be shown without a backend.

Verified as already fine: colours come from chart/status tokens (status hues only for status), no gradients in the kit, `StackedTimeline`/`DistributionBar` gate animations on `isLowPower`, no pie charts anywhere (a `pie` annotation renders a distribution bar), series are bounded upstream (the aggregation engine re-aggregates to a fixed number of buckets; `StackedTimeline` groups to `maxBars`), widths are measured so text is never stretched.

## 3. Follow-up (all done)

1. **Dashboard `TimeSeriesViz` moved off Recharts** onto `MultiSeriesChart` + `SeriesLegend` (N series, lines/areas/bars/stacked, thresholds, crosshair tooltip sorted by value, drag-zoom, M4 decimation, one path per series, half the columns in low power). `recharts` removed from `dashboards-frontend` and the lockfile. The duplicated formatters in `dashboards-frontend/src/lib/format.ts` now delegate to `@checkstack/ui`.
2. **Legend rows are real buttons** (`aria-pressed`, Enter/Space isolates, Shift/Ctrl/Cmd toggles, "Show all"), 24px targets, axe-clean.
3. **N series**: ten categorical hues (`--chart-1..10`, validated for 3:1 contrast on card, pairwise and neighbour distance, no violet, no status hues), then dash variants (`seriesStyle`, `assignSeriesStyles`).
4. **Time zone**: per-user preference (Local / UTC / named IANA zone) stored with the other personal UI preferences (`theme.getUiPreferences` / `setUiPreferences`, new nullable `time_zone` column), editable on Settings > Personal > Appearance, applied to chart ticks and tooltips, `formatDate` / `formatDateTime` / `formatTime` and the remaining direct `toLocale*` call sites; the zone is named on every time axis and tooltip. `TimeZoneBoundary` re-renders content on change.
5. **Metric unit**: `getMetricBuckets` additionally returns `unit` (additive, `check:api-stability` green); `MetricsSignalsTab` formats with it.
6. **Health-check tiles**: collapsed distribution tiles show the mini bar, `formatShare` ("<0.1%", never 0% for a non-zero count), thousands separators, boolean text "Yes - 98% of the time".
7. **SLO trend**: taller chart, target label with a halo that stays readable over the line.
8. **Stories typecheck**: `core/{dashboards,healthcheck,slo}-frontend/tsconfig.json` now include `stories` (with `@storybook/react` as a devDependency), so `bun run typecheck` covers them.

## 4. Story ids to inspect

Storybook launch config `storybook` (`bun run --cwd core/ui storybook`, port 6006) covers everything: `core/ui/.storybook/main.ts` now globs `../../*-frontend/stories/**/*.stories.@(ts|tsx)` in addition to `core/ui/stories`, so the health-check, SLO and dashboard stories appear in the same sidebar. (Those packages' tsconfigs include `stories`, so `bun run typecheck` checks them too.)

Open `http://localhost:6006/?path=/story/<id>`:

- **Multi series kit**: `charts-multiserieschart--ten-series-palette`, `--fourteen-series-dashed`, `--stacked-bars`, `--stacked-areas`, `--twenty-thousand-points`, `--dark-theme`; `charts-timeserieschart--utc-time-zone`
- **Time series**: `charts-timeserieschart--p-50-with-p-95` (nice ticks, x axis, legend), `--multi-day-axis`, `--single-point`, `--all-zero`, `--flat-line`, `--gaps-and-isolated-points`, `--dense-series`, `--very-large-values`, `--very-small-values`, `--negative-values`, `--availability-percent-with-target`, `--integer-counts`, `--long-series-labels`, `--narrow-container`, `--low-power`, `--light-and-dark`
- **Sparkline**: `charts-sparkline--stroke-widths`, `--single-point`, `--all-zero`, `--flat-non-zero`, `--gaps-and-nulls`, `--many-points`, `--very-large-and-very-small-values`, `--tones`
- **Stacked timeline**: `charts-stackedtimeline--daily-buckets`, `--single-bucket`, `--all-zero`, `--very-large-counts`, `--tiny-next-to-huge`, `--all-layers-custom-labels`, `--low-power`, `--with-incident`
- **Distribution**: `charts-distributionbar--many-categories`, `--long-labels`, `--single-slice`, `--all-zero`, `--very-large-and-very-small-shares`, `--low-power`
- **Category ribbon**: `charts-categoryribbon--many-distinct-categories`, `--very-many-cells`, `--long-category-value`, `--single-cell`
- **Stat tile**: `charts-stattile--long-label-and-huge-value`, `--no-data-yet`, `--single-sample-and-all-zero`, `--low-power`
- **Waterfalls**: `charts-requestwaterfall--single-phase`, `--zero-duration-phases`, `--all-zero`, `--very-large-durations`, `--very-small-phases`, `--long-phase-labels`; `charts-tracewaterfall--single-span`, `--zero-duration-spans`, `--many-services`
- **Status**: `status-heartbeatstrip--empty`, `--single-bucket`, `--all-down-and-all-no-data`, `--very-many-buckets`; `status-sloscale--graduated-scale-edges`; `status-primitives--kpi-value-edges`
- **Automatic health-check charts**: `health-checks-auto-chart-tiles--all-chart-types`, `--number-units-and-magnitudes`, `--single-bucket`, `--no-data`, `--all-zero`, `--gaps-in-the-data`, `--gauge-edges`, `--distribution-edges`, `--boolean-and-category-history`, `--many-tiles-priority-order`, `--assertion-tiles`, `--dark-theme` (click a tile to expand it)
- **SLO**: `slo-slotrendchart--healthy-above-target`, `--breaching-day`, `--single-snapshot`, `--no-snapshots`, `--all-perfect`, `--low-target-rough-month`, `--dark`
- **Dashboard panels**: `dashboards-chart-panels--time-series-area`, `--time-series-lines-two-series`, `--time-series-bars-stacked`, `--time-series-many-series`, `--time-series-twelve-series-palette`, `--time-series-side-legend-wide`, `--time-series-stacked-areas`, `--time-series-threshold-areas`, `--time-series-huge-series`, `--time-series-utc-time-zone`, `--time-series-named-time-zone`, `--dark-theme-many-series`, `--time-series-gaps-disconnected`, `--time-series-no-data`, `--time-series-single-point`, `--time-series-all-zero`, `--time-series-very-large-values-with-thresholds`, `--time-series-very-small-values`, `--time-series-narrow-panel`, `--stat-with-sparkline`, `--stat-no-data-and-single-point`, `--stat-huge-and-tiny-values`, `--gauge-thresholds`, `--gauge-edges`, `--bar-gauge-segmented-and-basic`, `--bar-gauge-empty-and-single`, `--dark-theme`

Toggle the toolbar theme for light/dark; reduced motion is shown by the `--low-power` stories (the kit's only motion is the entry fade on `StackedTimeline`/`DistributionBar` and the `StatTile` chevron).
