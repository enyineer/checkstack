/**
 * @deprecated The time-range grammar moved to `@checkstack/common`; these
 * re-exports are kept for one minor release.
 */
export {
  resolveTimeExpression,
  resolveTimeRange,
  isRelativeTimeRange,
  TIME_RANGE_PRESETS,
  REFRESH_INTERVALS,
  describeTimeRange,
  pickGrain,
  zoomOutTimeRange,
  type ResolvedTimeRange,
  type TimeRangePreset,
} from "@checkstack/common";
