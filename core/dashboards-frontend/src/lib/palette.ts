/**
 * Series colors, all theme tokens so charts follow light/dark mode. Ordered
 * for maximum adjacent contrast.
 */
export const SERIES_COLORS: readonly string[] = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-5))",
  "hsl(var(--aurora-1))",
  "hsl(var(--chart-4))",
  "hsl(var(--aurora-3))",
  "hsl(var(--status-ok))",
  "hsl(var(--status-info))",
  "hsl(var(--chart-3))",
  "hsl(var(--status-down))",
];

export function seriesColor(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length];
}

/** Colors of the dashboard status vocabulary. */
export const STATUS_CSS = {
  healthy: "hsl(var(--status-ok))",
  degraded: "hsl(var(--status-warn))",
  unhealthy: "hsl(var(--status-down))",
  maintenance: "hsl(var(--status-info))",
  unknown: "hsl(var(--status-unknown))",
} as const;

export const STATUS_LABEL = {
  healthy: "Healthy",
  degraded: "Degraded",
  unhealthy: "Unhealthy",
  maintenance: "Maintenance",
  unknown: "Unknown",
} as const;

/** Log level colors. */
export const LOG_LEVEL_CSS = {
  trace: "hsl(var(--muted-foreground))",
  debug: "hsl(var(--status-unknown))",
  info: "hsl(var(--status-info))",
  warn: "hsl(var(--status-warn))",
  error: "hsl(var(--status-down))",
  fatal: "hsl(var(--aurora-3))",
  unknown: "hsl(var(--muted-foreground))",
} as const;
