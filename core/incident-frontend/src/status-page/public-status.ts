import type { StatusOrNeutral } from "@checkstack/common";
import {
  IncidentSeverityEnum,
  IncidentStatusEnum,
} from "@checkstack/incident-common";
import {
  presentIncidentSeverity,
  presentIncidentStatus,
} from "../utils/badges.logic";

/**
 * Incident severity / lifecycle -> status + label for the PUBLIC status page.
 *
 * The public DTO carries both as plain strings (the page may be served by a
 * newer or older backend than this bundle), so these accept any string and fall
 * back to the grey `nodata` status for one this build does not know. The
 * severity mapping IS the app's canonical one (`presentIncidentSeverity`), so a
 * severity reads the same on the public page as everywhere else; the lifecycle
 * mapping below is the public timeline's own.
 */

/** Resolves a severity string to its status, defaulting to `nodata`. */
export function severityStatus(severity: string): StatusOrNeutral {
  const parsed = IncidentSeverityEnum.safeParse(severity);
  return parsed.success ? presentIncidentSeverity(parsed.data).status : "nodata";
}

/**
 * Incident lifecycle status -> colourblind-safe status for the update timeline
 * and the detail page, where the status change is the subject. An incident's
 * SEVERITY still owns the hue on the block CARD (one coloured dimension per
 * row).
 *
 * - amber (`degraded`) while the team is actively working the incident
 *   (investigating / identified / fixing),
 * - `neutral` once it is monitoring for recovery (a word only, never blue),
 * - green (`up`) when resolved.
 */
const INCIDENT_STATUS_KIND: Record<
  (typeof IncidentStatusEnum)["options"][number],
  StatusOrNeutral
> = {
  investigating: "degraded",
  identified: "degraded",
  fixing: "degraded",
  monitoring: "neutral",
  resolved: "up",
};

/** Resolve an incident status to its status, defaulting to the grey `nodata`. */
export function incidentStatusKind(status: string): StatusOrNeutral {
  const parsed = IncidentStatusEnum.safeParse(status);
  return parsed.success ? INCIDENT_STATUS_KIND[parsed.data] : "nodata";
}

/** Human label for an incident status, falling back to the raw value. */
export function incidentStatusLabel(status: string): string {
  const parsed = IncidentStatusEnum.safeParse(status);
  return parsed.success ? presentIncidentStatus(parsed.data).label : status;
}

/** The update timeline's mapping of a raw `statusChange` to colour and label. */
export const INCIDENT_STATUS_PRESENTER = {
  kind: incidentStatusKind,
  label: incidentStatusLabel,
};

/**
 * The detail kind the incidents widget declares on its items (`detailKind` on
 * the backend widget) and the public detail page is contributed for: the
 * `<kind>` of `/<kind>/<id>`.
 */
export const INCIDENT_DETAIL_KIND = "incident";
