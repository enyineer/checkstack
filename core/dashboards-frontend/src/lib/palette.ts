import type { StatusOrNeutral } from "@checkstack/common";
import type { LogEntry } from "@checkstack/dashboards-common";

/**
 * Series colors: the Porcelain categorical chart tokens (no violet, no
 * status hues - green/amber/red always mean status). Ordered for maximum
 * adjacent contrast; they follow light/dark mode.
 */
export const SERIES_COLORS: readonly string[] = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-5))",
  "hsl(var(--chart-6))",
];

export function seriesColor(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length];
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
