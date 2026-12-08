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

/**
 * Graphic CSS colour (theme token) of a threshold colour: bar, arc and area
 * fills (3:1 on surface). The stored enum values are kept; they render on the
 * Porcelain status scale: ok = up, warn = degraded, down = down, info =
 * neutral, primary = ink, muted = muted ink.
 */
export const THRESHOLD_CSS: Record<ThresholdColor, string> = {
  ok: "hsl(var(--status-up))",
  warn: "hsl(var(--status-degraded))",
  down: "hsl(var(--status-down))",
  info: "hsl(var(--status-neutral))",
  primary: "hsl(var(--foreground))",
  muted: "hsl(var(--muted-foreground))",
};

/**
 * Text CSS colour of a threshold colour: the AA-safe `-text` variants (4.5:1),
 * for values written in the threshold colour.
 */
export const THRESHOLD_TEXT_CSS: Record<ThresholdColor, string> = {
  ok: "hsl(var(--status-up-text))",
  warn: "hsl(var(--status-degraded-text))",
  down: "hsl(var(--status-down-text))",
  info: "hsl(var(--status-neutral-text))",
  primary: "hsl(var(--foreground))",
  muted: "hsl(var(--muted-foreground))",
};

/** Text colour on a solid {@link THRESHOLD_CSS} fill (Stat background mode). */
export const THRESHOLD_ON_FILL_CSS: Record<ThresholdColor, string> = {
  ok: "hsl(var(--status-up-foreground))",
  warn: "hsl(var(--status-degraded-foreground))",
  down: "hsl(var(--status-down-foreground))",
  info: "hsl(var(--status-neutral-foreground))",
  primary: "hsl(var(--primary-foreground))",
  muted: "hsl(var(--status-neutral-foreground))",
};

/** Editor labels: the status a colour stands for, not a hue name. */
export const THRESHOLD_LABELS: Record<ThresholdColor, string> = {
  ok: "Up",
  warn: "Degraded",
  down: "Down",
  info: "Neutral",
  primary: "Ink",
  muted: "Muted",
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

/** One threshold band along a min..max axis, as fractions in [0, 1]. */
export interface ThresholdBand {
  from: number;
  to: number;
  color: ThresholdColor;
}

/**
 * The threshold bands across `min..max` (fractions where each band starts and
 * ends, with its colour). Empty when thresholds are off or the range is empty.
 */
export function thresholdBands({
  thresholds,
  min,
  max,
}: {
  thresholds: Thresholds;
  min: number;
  max: number;
}): ThresholdBand[] {
  if (thresholds.mode === "none" || max <= min) return [];
  const frac = (v: number) => Math.min(1, Math.max(0, (v - min) / (max - min)));
  const steps = thresholds.steps.toSorted((a, b) => a.value - b.value);
  const bands: ThresholdBand[] = [];
  let start = 0;
  let color = thresholds.base;
  for (const step of steps) {
    const at = frac(step.value);
    if (at > start) bands.push({ from: start, to: at, color });
    start = Math.max(start, at);
    color = step.color;
  }
  if (start < 1) bands.push({ from: start, to: 1, color });
  return bands;
}

/**
 * The solid segments of a "segmented" bar gauge (stored display mode
 * `gradient`) filled up to `fraction`: each threshold band the fill crosses
 * becomes one flat segment in that band's colour. Without thresholds the bar
 * is a single segment in `fallback` (a series colour). No colour blending.
 */
export function segmentedBarFill({
  fraction,
  thresholds,
  min,
  max,
  fallback,
}: {
  fraction: number;
  thresholds: Thresholds;
  min: number;
  max: number;
  fallback: string;
}): Array<{ from: number; to: number; color: string }> {
  if (fraction <= 0) return [];
  const bands = thresholdBands({ thresholds, min, max });
  if (bands.length === 0) return [{ from: 0, to: fraction, color: fallback }];
  return bands
    .filter((band) => band.from < fraction)
    .map((band) => ({
      from: band.from,
      to: Math.min(band.to, fraction),
      color: THRESHOLD_CSS[band.color],
    }));
}
