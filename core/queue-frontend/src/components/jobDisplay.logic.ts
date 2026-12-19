/**
 * Pure presentation logic for the Queue Runtime panel. Status itself comes
 * from the common `jobStateToKind` mapper (completed up, failed down, every
 * other state a neutral word); this module only keeps the small helpers the
 * markup needs, so they stay unit-testable.
 */

/** Returns true when a job has been retried (attempts beyond the first run). */
export const hasRetried = (attempts: number): boolean => attempts > 1;
