/**
 * Severity tone used by plugin display logic (`StatusPill`, run-status and
 * event helpers). Prefer `StatusKind` for new code; this survives as the
 * shared tone vocabulary after `StatusIconChip` was removed.
 */
export type StatusTone = "ok" | "warn" | "error" | "info" | "neutral";
