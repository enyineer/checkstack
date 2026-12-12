/** A stored fraction (0 to 1) as the percentage a person reads, without float noise. */
export function fractionToPercent(fraction: number): number {
  return Math.round(fraction * 100 * 10_000) / 10_000;
}

/** A typed percentage as the stored fraction, clamped to 0 to 1. */
export function percentToFraction(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  const fraction = Math.round((percent / 100) * 1_000_000) / 1_000_000;
  return Math.min(1, Math.max(0, fraction));
}
