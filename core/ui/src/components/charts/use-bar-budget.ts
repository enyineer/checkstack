import { barBudget } from "./series-marks";
import { useMeasuredWidth } from "./use-measured-width";

/** Width assumed until the element is measured (before the first paint). */
const FALLBACK_WIDTH_PX = 240;

export interface UseBarBudgetResult {
  /** Callback ref for the element the bars are drawn in. */
  ref: (el: HTMLDivElement | null) => void;
  /** Measured width in px, null until the first measurement. */
  width: number | null;
  /** The most bars that fit: one per 3 px. Merge neighbours down to this. */
  maxBars: number;
}

/**
 * How many bars fit into an element. A strip with more buckets than this must
 * merge neighbours; otherwise the gaps eat the width and nothing is drawn.
 */
export function useBarBudget(): UseBarBudgetResult {
  const { ref, width } = useMeasuredWidth();
  return { ref, width, maxBars: barBudget({ width: width ?? FALLBACK_WIDTH_PX }) };
}
