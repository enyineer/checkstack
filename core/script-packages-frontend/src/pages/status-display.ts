import { countLabel, type StatusOrNeutral } from "@checkstack/common";
import {
  HostSyncStatusSchema,
  InstallStatusSchema,
  hostSyncStatusToKind,
  installStatusToKind,
  type AuditSeverity,
} from "@checkstack/script-packages-common";

/**
 * Porcelain status for the script-packages readouts. The domain mappers live
 * in `script-packages-common` (`installStatusToKind`, `hostSyncStatusToKind`,
 * `auditSeverityToKind`); these helpers only make them total over the loose
 * strings the page holds (an absent or unrecognized value is a neutral word)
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

/** How bad a known security problem is. */
export const AUDIT_SEVERITY_WORD: Record<AuditSeverity, string> = {
  critical: "Critical",
  high: "High",
  moderate: "Medium",
  low: "Low",
};

/** The state of the security check in words. */
export function securityCheckWord({
  checked,
  total,
}: {
  checked: boolean;
  total: number;
}): string {
  if (!checked) return "Not checked yet";
  return total === 0
    ? "No known security problems"
    : countLabel({ count: total, singular: "known security problem" });
}

/** Plain words for the install state; an unknown value reads "Not known yet". */
export const INSTALL_STATUS_WORD: Record<string, string> = {
  idle: "Not installed yet",
  installing: "Installing",
  ready: "Ready",
  error: "Failed",
};

/** Plain words for a satellite's sync state. */
export const HOST_SYNC_STATUS_WORD: Record<string, string> = {
  pending: "Waiting",
  syncing: "Installing",
  ready: "Up to date",
  error: "Failed",
};

/** The word for an install state value (never the raw enum). */
export function installStatusWord(status: string | undefined): string {
  return (status && INSTALL_STATUS_WORD[status]) || "Not known yet";
}

/** The word for a satellite sync value (never the raw enum). */
export function hostSyncStatusWord(status: string): string {
  return HOST_SYNC_STATUS_WORD[status] ?? "Not known yet";
}
