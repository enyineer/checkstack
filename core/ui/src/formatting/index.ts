/**
 * Shared, pure formatting helpers for the Checkstack UI.
 *
 * These are framework-agnostic (no React) and locale-aware (they pass an
 * `undefined` locale to `Intl` / `toLocale*` so output follows the runtime
 * locale rather than a hardcoded one). Use them instead of re-implementing
 * date / number / byte / percent / duration formatting inline.
 */

export {
  formatClockParts,
  setClockPreference,
  uses12Hour,
  usesTwelveHourClock,
  type ClockPreference,
} from "./clock";
export {
  formatClockTime,
  formatDate,
  formatDateTime,
  formatDateTimeMilliseconds,
  formatDateTimeSeconds,
  formatTime,
  formatWeekdayDateTime,
  type DateInput,
} from "./date";
export { formatMeasuredValue } from "./measured-value";
export {
  formatRelativeTime,
  type FormatRelativeTimeOptions,
  type RelativeTimeStyle,
} from "./relativeTime";
export {
  formatNumber,
  formatBytes,
  formatPercent,
  formatShare,
  type FormatNumberOptions,
  type FormatBytesOptions,
  type FormatPercentOptions,
} from "./number";
export { THIN_SPACE } from "./spacing";
export {
  formatMetricUnitValue,
  NO_VALUE,
  type FormatMetricUnitValueOptions,
} from "./metric-unit";
export {
  LOCAL_TIME_ZONE,
  UTC_TIME_ZONE,
  TIME_ZONE_STORAGE_KEY,
  isValidIanaZone,
  isValidTimeZonePreference,
  normalizeTimeZonePreference,
  resolveIntlZone,
  getTimeZonePreference,
  getDisplayIntlZone,
  setTimeZonePreference,
  subscribeTimeZonePreference,
  zonedParts,
  zoneOffsetMs,
  startOfZonedDay,
  formatZonedMonthDay,
  formatZonedClock,
  zoneAbbreviation,
  timeZoneLabel,
  formatChartTimestamp,
  formatChartTimeSpan,
  type TimeZonePreference,
  type ZonedParts,
} from "./time-zone";
