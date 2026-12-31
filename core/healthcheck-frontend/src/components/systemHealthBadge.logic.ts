import { STATUS_WORD, type StatusKind } from "@checkstack/common";
import type { SystemHealthStatus } from "@checkstack/healthcheck-common";

/** The badge to render, or `null` for no badge. */
export interface HealthBadgeModel {
  /** Porcelain status kind: `degraded` or `down` (unhealthy). */
  status: Extract<StatusKind, "degraded" | "down">;
  label: string;
}

/**
 * Decide the health badge for a system's rolled-up status.
 *
 * The badge flags PROBLEM states only:
 * - `unhealthy` -> `down` ("Down")
 * - `degraded`  -> `degraded` ("Degraded")
 *
 * `healthy` and `unknown` produce NO badge (return `null`). `unknown` means the
 * system is UNMEASURED - it has no checks, or none have run yet - which is "no
 * signal", not a fault. Rendering it as a badge would (before this) fall through
 * to the "Degraded" label and cry wolf on every check-less system, exactly the
 * false "Degraded" this guards against. `undefined` (still loading) also yields
 * no badge.
 *
 * When an incident forced the status, `overrideReason` is appended so hover /
 * assistive tech can explain WHY a system reads this way; it never changes the
 * status.
 */
export function resolveHealthBadge({
  status,
  overrideReason,
  resolvedStatus,
}: {
  status: SystemHealthStatus | undefined;
  overrideReason?: string;
  /**
   * The system's ONE resolved status (issue verdict combined with check
   * health), when the surface has it. It then decides the badge: a system an
   * open major incident takes down shows "Down" even with passing checks, and
   * the badge can never contradict the Status column beside it. Still flags
   * problem states only (`down` / `degraded`).
   */
  resolvedStatus?: StatusKind;
}): HealthBadgeModel | null {
  const own = ownHealthBadge({ status, overrideReason });
  if (resolvedStatus === undefined) return own;
  if (resolvedStatus !== "down" && resolvedStatus !== "degraded") return null;
  // The checks explain the status when they report the same problem (keeps the
  // incident-override detail); otherwise the verdict drove it.
  if (own?.status === resolvedStatus) return own;
  return { status: resolvedStatus, label: STATUS_WORD[resolvedStatus] };
}

function ownHealthBadge({
  status,
  overrideReason,
}: {
  status: SystemHealthStatus | undefined;
  overrideReason?: string;
}): HealthBadgeModel | null {
  if (!status || status === "healthy" || status === "unknown") {
    return null;
  }

  const baseLabel = status === "unhealthy" ? STATUS_WORD.down : STATUS_WORD.degraded;
  const label = overrideReason
    ? `${baseLabel} - forced by incident: ${overrideReason}`
    : baseLabel;

  return {
    status: status === "unhealthy" ? "down" : "degraded",
    label,
  };
}

/**
 * Whether a system row says "No health checks" (final UX critique L6: a
 * check-less system read "No data" with nothing to do about it). Only once
 * the bulk counts are in, and only for a system with no check assigned.
 */
export function showNoChecksHint({
  countsLoaded,
  count,
}: {
  countsLoaded: boolean;
  count: number;
}): boolean {
  return countsLoaded && count === 0;
}
