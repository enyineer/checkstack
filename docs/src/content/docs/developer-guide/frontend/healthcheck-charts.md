---
title: "Health check charts"
description: "The auto-generated metric tile grid, the @checkstack/ui chart primitives, and the diagram slot for strategy-specific health check visualizations."
---

Health check charts are generated automatically from the chart annotations on a strategy or collector result schema, and rendered with the shared chart kit in `@checkstack/ui`. This page covers the auto tile grid the platform builds for every check, the primitives you can reuse, and the diagram slot for shipping a strategy-specific visualization.

## The auto tile grid

Every check gets an auto-generated visualization with no per-strategy code: `AutoChartGrid` reads the strategy's aggregated result schema, extracts the chart annotations (`x-chart-*`), and renders one compact tile per annotated field. Fields are grouped by collector instance, and each group is a prioritized two-up grid (single column on mobile).

- **Ordering.** Tiles sort by the field's `x-chart-priority` (lower renders first, default `100`), so a headline metric leads its group without every field needing a weight. See the [chart metadata keys](/checkstack/developer-guide/backend/healthchecks/collectors/#chart-metadata-keys) for the annotation contract.
- **Density first, depth on demand.** Each tile is a `StatTile`: a muted label over a bold `tabular-nums` value, with a word-sized sparkline (numeric) or a ribbon footer (boolean/categorical). Clicking a tile expands it in place to a full chart that spans the row - a `TimeSeriesChart` with the anomaly Expected band for numeric metrics, a `KpiValue` over a `GraduatedScale` for gauges, a `DistributionBar` for distributions, or a `HeartbeatStrip` / `CategoryRibbon` for boolean and categorical history.
- **Assertion tiles lead each group.** Before the metric tiles, each collector group renders one pass-rate tile per configured assertion (see [Assertion tiles](#assertion-tiles) below).
- **Collector identity.** The qualified collector id (for example `collector-hardware-backend.cpu`) is demoted to a hover title on the group header and tiles; the group heading shows the clean collector name.

You do not call `AutoChartGrid` directly - the drawer and the history detail view render it for you from a `HealthCheckDiagramSlotContext`.

## The `@checkstack/ui` chart primitives

The chart kit is exported from `@checkstack/ui`. Build any custom diagram on these rather than pulling in a charting library; they are honest (straight-segment lines, no dishonest splines), token-driven for light/dark, and gate motion behind `usePerformance().isLowPower`.

| Primitive | Use for |
|-----------|---------|
| `TimeSeriesChart` | One metric over time (p50 with an optional p95 line): round y ticks, a time axis in the user's time zone, healthy band, reference line, and a hover tooltip (`useBandHover` + `ChartTooltip`). |
| `MultiSeriesChart` + `SeriesLegend` | Any number of series (lines, areas, bars, stacked): shared palette, keyboard-operable legend with a swatch per series, threshold lines and bands, a hover crosshair whose tooltip lists the series sorted by value, drag-to-zoom. The dashboard time series panel is built on it. |
| `Sparkline` | A word-sized inline trend, with a `tone`. |
| `GraduatedScale` | A single 0-100 value (rates, percentages) as a flat graduated ruler with a bar in the status color. |
| `StackedTimeline` | Stacked status counts per bucket (healthy/degraded/unhealthy), status-triad tokens. The required `unit` (singular: `"run"`, `"line"`) names what is counted in the "Highest: 1,200 runs" scale line. |
| `HeartbeatStrip` | A per-bucket status history strip; status is encoded as tick height (boolean up/down). More buckets than fit are merged and the worst status wins; none at all draws a "No data" box. |
| `CategoryRibbon` | A categorical history strip - a changed value shows in the warn tone. |
| `DistributionBar` | A horizontal stacked distribution with a legend (`showLegend={false}` gives the bare bar used by collapsed tiles). Shares use `formatShare`: a non-zero share is never "0%" (it reads "<0.1%"). Slices past `maxSlices` become a gray, striped "Other (N)". |
| `StatTile` | A metric tile: label, value, delta chip, sparkline/ribbon footer, click-to-expand disclosure. |
| `ChartCard` | Flat card chrome with a number-led header (`chartCardChromeClass()` returns the same skin as a class string). |
| `ChartTooltip` | The single shared chart tooltip. |

All are presentational and framework-free at the math layer (the `chart-math` helpers are exported too, handy when you shape your own data).

### Axes, units and edge cases

`TimeSeriesChart` picks round tick values (0 / 100 / 200 / 300, never 147 / 221 / 285) and labels the time axis on round times of the user's display time zone (see below); the tick count follows the measured width. Pass `unit` so the steps are round in that unit: 1, 2 or 5 KB/MB/GB for `bytes`, and 10, 15 or 30 seconds or minutes for `ms` and `s`. Pass `formatY` to format both the axis and the tooltip, `formatTooltipY` when the tooltip needs more precision than the axis, `integerTicks` for counts, and `zeroFloor={false}` for values that live far from zero (an availability percentage). Straight segments are the only mode, a lone sample between gaps draws as a dot, an area closes at zero when zero is in range, a line breaks only where a gap is longer than about three times the usual distance between samples (so a metric scraped every five minutes is a line), and the chart has no animation, so there is no low-power variant to maintain.

Format values for a unit with `formatMetricUnitValue({ value, unit })` from `@checkstack/ui`. It scales `ms` and `s` into readable magnitudes (125000 ms is 2.1min), `bytes` in 1024 steps, keeps two decimals for percentages near 100 (99.95% is never shown as 100%), spaces word units ("5 days") and compacts large counts (12.5K). The health-check tiles and the metric, log and SLO charts all use it.

```tsx
import { TimeSeriesChart, formatMetricUnitValue } from "@checkstack/ui";

<TimeSeriesChart
  primary={{ id: "latency", label: "Latency", points }}
  unit="ms"
  formatY={(value) => formatMetricUnitValue({ value, unit: "ms" })}
/>;
```

### Many series

`MultiSeriesChart` takes already-styled series. Assign colors with `assignSeriesStyles({ ids })` and wire the legend with `SeriesLegend` and `nextHiddenSet`. The palette is nine hues and the ink color from the `--chart-1..10` tokens, none of them a status color. Neighbors stay apart in light, in dark and with every kind of color blindness; where two hues get close the later one is dashed, and past ten series the hues repeat with new dashes, so 40 series all look different. Pass `dash` along with `color`: bars and slices turn it into a stripe pattern. `chart-palette.test.ts` measures the shipped values.

```tsx
import {
  MultiSeriesChart,
  SeriesLegend,
  assignSeriesStyles,
  nextHiddenSet,
} from "@checkstack/ui";

const styles = assignSeriesStyles({ ids: all.map((s) => s.id) });
<MultiSeriesChart
  series={visible.map((s) => ({ ...s, color: styles.get(s.id)!.color, dash: styles.get(s.id)!.dash }))}
  from={from}
  to={to}
  formatY={(v) => formatMetricUnitValue({ value: v, unit: "ms" })}
/>;
```

Each series is one `<path>` (bars too) and a series far denser than the plot is decimated per pixel column (M4: spikes survive), so cost does not grow with the data. Legend entries are buttons: Enter or Space shows only that series, Shift+Enter (or Ctrl/Command-click) toggles it, and "Show all" restores the rest. With `maxHeightPx` the legend shows whole rows only, and "+N more" opens the full list.

> [!IMPORTANT]
> A chart never leaves data out without saying so. Sum what does not fit into an "Other" series (`assignSeriesStyles({ ids, otherIds })` draws it gray), or name the number that is shown.

Give a threshold line a `label`, or leave it out to show its value. The label looks for a place beside the data on its own. When you draw your own SVG, take `ThresholdLine`, `ThresholdLabel`, `pointMarks` and `ChartNoData` from the kit, so a single sample stays visible and an empty chart says "No data".

### Time zone

Charts, tooltips and the shared formatters (`formatDate`, `formatDateTime`, `formatTime`, `formatChartTimestamp`) render in the user's display time zone: local time (default), UTC or a named zone, set on **Settings > Personal > Appearance** and stored with the user's other interface preferences (`theme.setUiPreferences`, field `timeZone`). Time axes put their ticks on round times of that zone and name it (bottom left of the axis, and in the tooltip). Read it with `useTimeZonePreference()` and format with `formatChartTimestamp({ t })`; do not call `toLocaleString` for a timestamp.

`StackedTimeline` shows a legend of the layers present (turn it off with `showLegend={false}`) and titles day-long buckets with dates only. Its last axis label names the time zone.

### Example: a distribution over buckets

```tsx
import { DistributionBar, type DistributionSlice } from "@checkstack/ui";
import type { HealthCheckDiagramSlotContext } from "@checkstack/healthcheck-common";

export function HttpStatusDistribution({
  buckets,
}: HealthCheckDiagramSlotContext<{ statusCodeDistribution?: Record<string, number> }>) {
  const totals: Record<string, number> = {};
  for (const bucket of buckets) {
    const dist = bucket.aggregatedResult?.statusCodeDistribution ?? {};
    for (const [code, count] of Object.entries(dist)) {
      totals[code] = (totals[code] ?? 0) + count;
    }
  }

  const slices: DistributionSlice[] = Object.entries(totals).map(
    ([code, value]) => ({ id: code, label: code, value }),
  );

  return (
    <DistributionBar
      slices={slices}
      ariaLabel="HTTP status code distribution over the loaded window"
    />
  );
}
```

## The diagram slot

For a visualization that goes beyond the auto tile grid, contribute to the `HealthCheckDiagramSlot`. The context always carries aggregated bucket data - the platform's cross-tier aggregation engine picks the right tier (raw, hourly, or daily) and re-aggregates to a fixed number of target points, so a diagram renders identically across time ranges.

```ts
interface HealthCheckDiagramSlotContext<TAggregatedResult = unknown> {
  systemId: string;
  configurationId: string;
  strategyId: string;
  buckets: TypedAggregatedBucket<TAggregatedResult>[];
}
```

Each bucket is an `AggregatedBucket` with a typed `aggregatedResult`:

```ts
interface AggregatedBucketBase {
  bucketStart: Date;
  bucketEnd: Date;
  bucketIntervalSeconds: number;
  runCount: number;
  healthyCount: number;
  degradedCount: number;
  unhealthyCount: number;
  successRate: number;
  avgLatencyMs?: number;
  minLatencyMs?: number;
  maxLatencyMs?: number;
  p95LatencyMs?: number;
}

type TypedAggregatedBucket<TAggregatedResult> = AggregatedBucketBase & {
  aggregatedResult?: TAggregatedResult;
};
```

> [!NOTE]
> The context is aggregated-only. There is no separate raw-mode component: shape your diagram to read `buckets`, and it works for every time range. `aggregatedResult` is dropped from very old daily rollups, so always guard it with `?.`.

### Register a diagram extension

Declare the diagram with `defineDiagramExtension` in your strategy's FRONTEND package and register it. The slot, its context types and the helper live in `@checkstack/healthcheck-common`, so a third-party strategy plugin never depends on `@checkstack/healthcheck-frontend` (and never bundles it into its remote). The names below are placeholders for your own plugin:

```tsx
// @checkstack/healthcheck-myproto-frontend/src/index.tsx
import { createFrontendPlugin } from "@checkstack/frontend-api";
import { defineDiagramExtension } from "@checkstack/healthcheck-common";
import { pluginMetadata } from "@checkstack/healthcheck-myproto-common";
import { MyProtoStatusDistribution } from "./charts/MyProtoStatusDistribution";

const statusDiagram = defineDiagramExtension({
  plugin: pluginMetadata,
  id: "status-distribution", // -> "healthcheck-myproto.status-distribution"
  // Its props are typed `HealthCheckDiagramSlotContext<MyProtoAggregatedResult>`.
  component: MyProtoStatusDistribution,
});

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [statusDiagram],
});
```

The component renders only for checks of your plugin's strategies (`ctx.strategyId` is qualified, `<pluginId>.<strategy id>`), so an extension never leaks into another plugin's charts. When your plugin owns several strategies and the diagram fits only one, pass the strategy's local id as `strategyId: "myproto"`.

### Accessing the data directly

For a bespoke surface outside the slot, `useHealthCheckData` from `@checkstack/healthcheck-frontend` returns a ready-to-use context plus loading, error and access state. This is for plugins that ship with the platform: a third-party plugin never depends on `@checkstack/healthcheck-frontend`.

```tsx
import { useHealthCheckData } from "@checkstack/healthcheck-frontend";

function MyVisualization({ systemId, configurationId, strategyId, dateRange }) {
  const { context, loading, hasAccess, error, refetch } = useHealthCheckData({
    systemId,
    configurationId,
    strategyId,
    dateRange,
  });

  if (loading) return <Skeleton variant="card" />;
  if (!hasAccess) return <NoAccessBanner />;
  if (error) {
    return <QueryErrorState error={error} resource="check history" onRetry={refetch} />;
  }
  if (!context) return null;

  return <MyChart buckets={context.buckets} />;
}
```

## Seeing every chart in Storybook

Every primitive has stories with edge cases (empty, a single point, all zero, gaps, very large and very small values, many categories, long labels, light and dark, reduced motion) under **Charts** and **Status** in the `@checkstack/ui` Storybook. The automatic tile kinds (one tile per `x-chart-type`, built from a real result schema through `buildTileModels`) are under **Health checks / Auto chart tiles**. Storybook also loads `core/*-frontend/stories/**/*.stories.tsx`, so a feature package can ship stories for charts that depend on its own models.

## Assertion tiles

Every collector group in the auto grid leads with a pass-rate tile per configured assertion. Each tile is a `StatTile` whose value is the latest pass rate and whose sparkline is the pass rate over the loaded window; expanding it reveals a `StackedTimeline` of pass/fail counts per bucket.

The tiles are seeded from the configuration's **current** assertions (so a freshly-added assertion appears before any data exists) and matched to historical series by the canonical assertion key. A series whose configuring assertion was edited away still renders, flagged "No longer configured - historical data only". The per-assertion counts come from the aggregate buckets' assertion stats; see [Assertion outcomes and analytics](/checkstack/developer-guide/backend/healthchecks/collectors/#assertion-outcomes-and-analytics) for the backend contract.

For the per-run view (pass/fail rows with expected vs actual), see the Assertions tab documented in [the master-detail pattern](/checkstack/developer-guide/frontend/master-detail/), which the health check history page uses as its reference implementation.

## Next steps

- [Collector plugin development](/checkstack/developer-guide/backend/healthchecks/collectors/) - the chart metadata and assertion contracts.
- [Health check data management](/checkstack/developer-guide/backend/healthchecks/data-management/) - the tiered storage and aggregation the buckets come from.
- [Master-detail pattern](/checkstack/developer-guide/frontend/master-detail/) - the run history split view and `RunDetailPanel`.
- [Extension points](/checkstack/developer-guide/frontend/extension-points/) - the general slot system.
