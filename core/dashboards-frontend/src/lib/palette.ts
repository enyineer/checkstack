import type { StatusOrNeutral } from "@checkstack/common";
import { seriesStyle } from "@checkstack/ui";
import type { LogEntry } from "@checkstack/dashboards-common";

/**
 * Series colour at `index`: the shared categorical chart palette (ten hues,
 * no status hues, validated for contrast in light and dark; see
 * `@checkstack/ui` `seriesStyle`, which also varies the dash pattern once the
 * hues repeat).
 */
export function seriesColor(index: number): string {
  return seriesStyle({ index }).color;
}

/**
 * Log level status kinds: fatal/error down, warn degraded, the rest neutral
 * (no glyph). Dashboard `status` columns map through dashboards-common's
 * `dashboardStatusToKind` and render with `StatusBadge`.
 */
export const LOG_LEVEL_STATUS: Readonly<Record<LogEntry["level"], StatusOrNeutral>> = {
  trace: "neutral",
  debug: "neutral",
  info: "neutral",
  warn: "degraded",
  error: "down",
  fatal: "down",
  unknown: "neutral",
};
