/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { IncidentHealthOverride, IncidentSeverity, IncidentStatus } from "./schemas";

const INCIDENT_SEVERITY_KIND: Readonly<Record<IncidentSeverity, StatusOrNeutral>> = {
  critical: "down",
  major: "degraded",
  minor: "neutral",
};

/**
 * An incident's severity: the coloured dimension of an incident row.
 * A MINOR incident is neutral (no glyph, PLAN.md M15).
 */
export function incidentSeverityToKind({ severity }: { severity: IncidentSeverity }): StatusOrNeutral {
  return INCIDENT_SEVERITY_KIND[severity];
}

const INCIDENT_STATUS_KIND: Readonly<Record<IncidentStatus, StatusOrNeutral>> = {
  investigating: "neutral",
  identified: "neutral",
  fixing: "neutral",
  monitoring: "neutral",
  resolved: "neutral",
};

/**
 * An incident's lifecycle status. Lifecycle words are never coloured.
 */
export function incidentStatusToKind({ status }: { status: IncidentStatus }): StatusOrNeutral {
  return INCIDENT_STATUS_KIND[status];
}

const INCIDENT_HEALTH_OVERRIDE_KIND: Readonly<Record<IncidentHealthOverride, StatusOrNeutral>> = {
  degraded: "degraded",
  unhealthy: "down",
};

/**
 * The health an incident forces onto its systems.
 */
export function incidentHealthOverrideToKind({ override }: { override: IncidentHealthOverride }): StatusOrNeutral {
  return INCIDENT_HEALTH_OVERRIDE_KIND[override];
}
