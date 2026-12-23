/**
 * Chart primitives for the UI rework (see `reviews/design/SYNTHESIS-SPEC.md`).
 *
 * Honest, token-driven, light/dark SVG charts: straight-segment lines (no
 * dishonest splines), flat fills (no gradients), chart tokens only,
 * motion gated behind `usePerformance().isLowPower`.
 *
 * The main `core/ui/src/index.ts` barrel wires this in separately.
 */
export {
  TimeSeriesChart,
  type TimeSeriesChartProps,
  type TimeSeries,
  type HealthyBand,
  type ReferenceLineSpec,
} from "./TimeSeriesChart";
export {
  MultiSeriesChart,
  type MultiSeriesChartProps,
  type PlotSeries,
  type PlotBand,
  type PlotLine,
} from "./MultiSeriesChart";
export {
  SeriesLegend,
  legendHeightPx,
  useLegendRowPx,
  type SeriesLegendProps,
  type SeriesLegendItem,
} from "./SeriesLegend";
export {
  assignSeriesStyles,
  seriesStyle,
  SERIES_TOKEN_ORDER,
  OTHER_SERIES_STYLE,
  type SeriesStyle,
} from "./chart-palette";
export { ChartNoData } from "./ChartNoData";
export { SeriesSwatch } from "./SeriesSwatch";
export { ThresholdLine, ThresholdLabel } from "./ThresholdLine";
export {
  placeThresholdLabel,
  type LabelBox,
  type PlacedLabel,
} from "./threshold-label.logic";
export {
  barBudget,
  barSlots,
  breakAtGaps,
  groupNeighbours,
  pointMarks,
  usualGap,
} from "./series-marks";
export { useBarBudget } from "./use-bar-budget";
export { nextHiddenSet, downsampleM4 } from "./multi-series.logic";
export { Sparkline, type SparklineProps, type SparklineTone } from "./Sparkline";
export {
  TraceWaterfall,
  type TraceWaterfallProps,
  type WaterfallSpan,
  type WaterfallSpanStatus,
} from "./TraceWaterfall";
export {
  buildTraceTree,
  flattenVisibleRows,
  serviceStyles,
  collectParentSpanIds,
  formatSpanDuration,
  toMs,
  type TraceTree,
  type TraceTreeNode,
  type WaterfallRow,
} from "./TraceWaterfall.logic";
export {
  ChartTooltip,
  type ChartTooltipProps,
  type ChartTooltipRow,
  type ChartTooltipTone,
} from "./ChartTooltip";
export {
  ChartCard,
  chartCardChromeClass,
  type ChartCardProps,
} from "./ChartCard";
export {
  StackedTimeline,
  type StackedTimelineProps,
  type StackedTimelineTooltipContent,
} from "./StackedTimeline";
export { useBandHover, type UseBandHoverResult } from "./use-band-hover";
export {
  StatTile,
  type StatTileProps,
  type StatTileDelta,
  type StatTileTone,
} from "./StatTile";
export {
  DistributionBar,
  type DistributionBarProps,
} from "./DistributionBar";
export {
  CategoryRibbon,
  type CategoryRibbonProps,
} from "./CategoryRibbon";

// Shared, framework-free math + types (handy for callers building data).
export {
  extentOf,
  padRange,
  scaleLinear,
  projectSeries,
  toPolylineSegments,
  toAreaPaths,
  downsampleStacked,
  stackFractions,
  bandIndexAtX,
  pointIndexAtX,
  nearestIndexByFraction,
  layoutDistribution,
  summarizeCategories,
  computeDelta,
  deltaSentiment,
  DISTRIBUTION_OTHER_ID,
  type SeriesPoint,
  type Range,
  type PlotBox,
  type RibbonStatus,
  type RibbonCell,
  type StackTone,
  type StackedBucket,
  type StackedBar,
  type DistributionSlice,
  type LaidOutDistributionSlice,
  type CategoryCell,
  type DeltaDirection,
} from "./chart-math";
