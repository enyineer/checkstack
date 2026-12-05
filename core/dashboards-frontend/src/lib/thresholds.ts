import type { ThresholdColor, Thresholds } from "@checkstack/dashboards-common";

export {
  ThresholdColorSchema,
  ThresholdStepSchema,
  ThresholdsSchema,
  DEFAULT_THRESHOLDS,
  type ThresholdColor,
  type ThresholdStep,
  type Thresholds,
} from "@checkstack/dashboards-common";

/** CSS color (theme token) of a threshold color. */
export const THRESHOLD_CSS: Record<ThresholdColor, string> = {
  ok: "hsl(var(--status-ok))",
  warn: "hsl(var(--status-warn))",
  down: "hsl(var(--status-down))",
  info: "hsl(var(--status-info))",
  primary: "hsl(var(--primary))",
  muted: "hsl(var(--muted-foreground))",
};

export const THRESHOLD_LABELS: Record<ThresholdColor, string> = {
  ok: "Green",
  warn: "Amber",
  down: "Red",
  info: "Blue",
  primary: "Brand",
  muted: "Gray",
};

/**
 * The threshold color for a value, or `undefined` when thresholds are off or
 * there is no value.
 */
export function pickThresholdColor({
  value,
  thresholds,
}: {
  value: number | null;
  thresholds: Thresholds;
}): ThresholdColor | undefined {
  if (thresholds.mode === "none" || value === null) return undefined;
  let color = thresholds.base;
  const sorted = thresholds.steps.toSorted((a, b) => a.value - b.value);
  for (const step of sorted) {
    if (value >= step.value) color = step.color;
  }
  return color;
}
