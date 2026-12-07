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

/** Colors of the dashboard status vocabulary. */
export const STATUS_CSS = {
  healthy: "hsl(var(--status-up))",
  degraded: "hsl(var(--status-degraded))",
  unhealthy: "hsl(var(--status-down))",
  maintenance: "hsl(var(--status-maintenance))",
  unknown: "hsl(var(--status-nodata))",
} as const;

export const STATUS_LABEL = {
  healthy: "Healthy",
  degraded: "Degraded",
  unhealthy: "Unhealthy",
  maintenance: "Maintenance",
  unknown: "Unknown",
} as const;

/** Log level colors: fatal/error down, warn degraded, the rest muted. */
export const LOG_LEVEL_CSS = {
  trace: "hsl(var(--muted-foreground))",
  debug: "hsl(var(--muted-foreground))",
  info: "hsl(var(--muted-foreground))",
  warn: "hsl(var(--status-degraded))",
  error: "hsl(var(--status-down))",
  fatal: "hsl(var(--status-down))",
  unknown: "hsl(var(--muted-foreground))",
} as const;
