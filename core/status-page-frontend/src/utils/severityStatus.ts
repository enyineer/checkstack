import type { StatusOrNeutral } from "@checkstack/common";
import { statusKindStyles } from "@checkstack/ui";

/**
 * Incident severity -> colorblind-safe status for the PUBLIC status page.
 *
 * Kept in lock-step with the canonical incident mapping in
 * `core/incident-frontend/src/utils/badges.logic.ts` (`presentIncidentSeverity`):
 * `critical` -> down (red), `major` -> degraded (amber), `minor` -> neutral (no status hue; labelled "Informational").
 * A `minor` incident used to fall through to the grey `nodata` status,
 * which read as "inert/unknown" rather than "lowest-impact problem".
 *
 * status-page-frontend is a platform-layer package and MUST NOT import the
 * domain `incident-*` packages (see `.claude/rules/dependencies.md`), so the
 * mapping is replicated here against the shared status model
 * (`StatusOrNeutral` from `@checkstack/common`) rather than imported from `incident-frontend`.
 */
const SEVERITY_STATUS: Record<string, StatusOrNeutral> = {
  critical: "down",
  major: "degraded",
  minor: "neutral",
};

/** Resolves a severity string to its status, defaulting to `nodata`. */
export function severityStatus(severity: string): StatusOrNeutral {
  return SEVERITY_STATUS[severity] ?? "nodata";
}

/** Text colour class (Porcelain status token) for an incident severity. */
export function severityPillClass(severity: string): string {
  return statusKindStyles[severityStatus(severity)].text;
}
