import type { StatusOrNeutral } from "@checkstack/common";

/**
 * Incident lifecycle status -> colourblind-safe status + label for the
 * PUBLIC status page.
 *
 * Kept in lock-step with the incident status enum (`incident-common`:
 * investigating / identified / fixing / monitoring / resolved). status-page-
 * frontend is a platform-layer package and MUST NOT import the domain
 * `incident-*` packages (see `.claude/rules/dependencies.md`), so the mapping is
 * replicated here against the shared status model - the same
 * arrangement `severityStatus.ts` and `maintenanceStatusKind.ts` use.
 *
 * The lifecycle carries the hue on the DETAIL / update-timeline surfaces so a
 * reader can tell the status change apart from the message (the reported bug:
 * it was rendered in the muted grey `text-muted-foreground`). An incident's
 * SEVERITY still owns the hue on the block CARD (one coloured dimension per
 * row); these statuses are for the status label itself where it is the subject.
 *
 * - amber (`degraded`) while the team is actively working the incident
 *   (investigating / identified / fixing),
 * - `neutral` once it is monitoring for recovery (a word only, never blue),
 * - green (`up`) when resolved.
 */
const INCIDENT_STATUS_KIND: Record<string, StatusOrNeutral> = {
  investigating: "degraded",
  identified: "degraded",
  fixing: "degraded",
  monitoring: "neutral",
  resolved: "up",
};

const INCIDENT_STATUS_LABEL: Record<string, string> = {
  investigating: "Investigating",
  identified: "Identified",
  fixing: "Fixing",
  monitoring: "Monitoring",
  resolved: "Resolved",
};

/** Resolve an incident status to its status, defaulting to the grey `nodata`. */
export function incidentStatusKind(status: string): StatusOrNeutral {
  return INCIDENT_STATUS_KIND[status] ?? "nodata";
}

/** Human label for an incident status, falling back to the raw value. */
export function incidentStatusLabel(status: string): string {
  return INCIDENT_STATUS_LABEL[status] ?? status;
}
