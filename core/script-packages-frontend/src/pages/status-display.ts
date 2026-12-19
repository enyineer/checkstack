import type { StatusOrNeutral } from "@checkstack/common";
import {
  HostSyncStatusSchema,
  InstallStatusSchema,
  hostSyncStatusToKind,
  installStatusToKind,
} from "@checkstack/script-packages-common";

/**
 * Porcelain status for the script-packages readouts. The domain mappers live
 * in `script-packages-common` (`installStatusToKind`, `hostSyncStatusToKind`,
 * `auditSeverityToKind`); these helpers only make them total over the loose
 * strings the page holds (an absent or unrecognised value is a neutral word)
 * and derive the overall audit posture.
 */

/** Status for an install-state value (the backend's `status` string). */
export function installStatusKind(status: string | undefined): StatusOrNeutral {
  const parsed = InstallStatusSchema.safeParse(status);
  return parsed.success
    ? installStatusToKind({ status: parsed.data })
    : "neutral";
}

/** Status for a satellite sync value. */
export function satelliteSyncKind(status: string): StatusOrNeutral {
  const parsed = HostSyncStatusSchema.safeParse(status);
  return parsed.success
    ? hostSyncStatusToKind({ status: parsed.data })
    : "neutral";
}

/** Per-severity advisory counts used to derive overall audit posture. */
export interface AuditCounts {
  critical: number;
  high: number;
  moderate: number;
  low: number;
}

/**
 * Overall vulnerability-audit posture: `up` with no open advisories, `down`
 * when any critical advisory is present, `degraded` for high, and `neutral`
 * when only moderate/low advisories remain (the same scale as
 * `auditSeverityToKind`). Advisories without a breakdown are treated as down.
 */
export function auditPostureKind(params: {
  total: number;
  counts?: AuditCounts;
}): StatusOrNeutral {
  const { total, counts } = params;
  if (total <= 0) return "up";
  if (!counts) return "down";
  if (counts.critical > 0) return "down";
  if (counts.high > 0) return "degraded";
  if (counts.moderate > 0 || counts.low > 0) return "neutral";
  // Advisories exist but the breakdown is empty - treat as down.
  return "down";
}
