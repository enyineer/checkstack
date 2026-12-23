import type { StatusOrNeutral } from "@checkstack/common";
import { seriesStyle } from "@checkstack/ui";
import type { LogEntry } from "@checkstack/dashboards-common";

/**
 * Series colour at `index`: the shared categorical chart palette (nine hues
 * and ink, no status hues, measured for contrast and color blindness in light
 * and dark; see `@checkstack/ui` `seriesStyle`, which adds a dash pattern where
 * color alone is not enough).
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
