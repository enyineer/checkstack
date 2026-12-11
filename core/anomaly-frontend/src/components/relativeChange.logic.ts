/** A stored fraction of the baseline as the percentage a person reads, without float noise. */
export function fractionToPercent(fraction: number): number {
  return Math.round(fraction * 100 * 10_000) / 10_000;
}

/** A typed percentage as the stored fraction; never negative, no upper bound. */
export function percentToFraction(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round((percent / 100) * 1_000_000) / 1_000_000;
}
