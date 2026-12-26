import { MAX_RECOVERY_MS } from "./kind";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Floor of the flap lookback W. */
export const MIN_FLAP_LOOKBACK_MS = HOUR;
/** Floor of the stable time S a flapping problem must stay healthy before it closes. */
export const MIN_STABLE_MS = 30 * MINUTE;
/** Bounds of the "Automatic" recovery time of a periodic check. */
export const AUTOMATIC_RECOVERY_MIN_MS = 2 * MINUTE;
export const AUTOMATIC_RECOVERY_MAX_MS = 30 * MINUTE;

/** The three windows of a problem's life, all derived from one knob (R). */
export interface ProblemWindows {
  /** R: how long it must stay healthy before it closes. */
  recoveryMs: number;
  /** W: a bad signal within W after close reopens it as Flapping. */
  flapLookbackMs: number;
  /** S: how long a flapping problem must stay healthy before it closes. */
  stableMs: number;
}

/** Clamp a recovery time to the allowed range (0 .. 24 h). */
export function clampRecoveryMs({ recoveryMs }: { recoveryMs: number }): number {
  if (!Number.isFinite(recoveryMs)) return 0;
  return Math.min(MAX_RECOVERY_MS, Math.max(0, Math.round(recoveryMs)));
}

/**
 * Derive W and S from R: `W = max(1 h, 4 R)` (or the kind's / source's fixed
 * lookback) and `S = max(30 min, 3 R)`.
 */
export function deriveProblemWindows({
  recoveryMs,
  flapLookbackMs,
}: {
  recoveryMs: number;
  flapLookbackMs?: number;
}): ProblemWindows {
  const r = clampRecoveryMs({ recoveryMs });
  return {
    recoveryMs: r,
    flapLookbackMs:
      flapLookbackMs !== undefined && flapLookbackMs > 0
        ? Math.min(flapLookbackMs, 7 * 24 * HOUR)
        : Math.max(MIN_FLAP_LOOKBACK_MS, 4 * r),
    stableMs: Math.max(MIN_STABLE_MS, 3 * r),
  };
}

/**
 * "Automatic" recovery time of a periodic check: about two runs, between 2
 * and 30 minutes (`clamp(2 x interval, 2 min, 30 min)`).
 */
export function automaticRecoveryMs({ intervalMs }: { intervalMs: number }): number {
  return Math.min(
    AUTOMATIC_RECOVERY_MAX_MS,
    Math.max(AUTOMATIC_RECOVERY_MIN_MS, 2 * Math.max(0, intervalMs)),
  );
}
