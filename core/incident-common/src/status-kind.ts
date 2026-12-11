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

/**
 * The user-facing word for an incident severity. THE one place the label lives:
 * every surface (lists, detail, status page, signals, AI summaries) calls this
 * instead of printing the raw enum value.
 *
 * The stored/API value stays `minor` (DB enum, REST/MCP payloads, automations
 * and GitOps configs all match on it, so renaming would be a breaking data
 * migration); only the presentation says "Informational", because a minor
 * incident carries no status colour and reads as information, not as a
 * smaller outage.
 */
const INCIDENT_SEVERITY_LABEL: Readonly<Record<IncidentSeverity, string>> = {
  critical: "Critical",
  major: "Major",
  minor: "Informational",
};

export function incidentSeverityLabel({ severity }: { severity: IncidentSeverity }): string {
  return INCIDENT_SEVERITY_LABEL[severity];
}

/**
 * Like {@link incidentSeverityLabel} for an untyped severity string (e.g. a
 * public DTO field). Unknown values fall back to the raw string.
 */
export function incidentSeverityLabelOrRaw({ severity }: { severity: string }): string {
  return severity in INCIDENT_SEVERITY_LABEL
    ? INCIDENT_SEVERITY_LABEL[severity as IncidentSeverity]
    : severity;
}

/**
 * Option labels for a severity picker (`field.enum(values, { labels })`), so a
 * form, the automation editor and an AI agent's JSON Schema all show the same
 * words as every other incident surface.
 */
export const INCIDENT_SEVERITY_OPTION_LABELS: Readonly<
  Record<IncidentSeverity, { label: string; description: string }>
> = {
  minor: {
    label: INCIDENT_SEVERITY_LABEL.minor,
    description: "No visible impact, or a heads-up for readers.",
  },
  major: { label: INCIDENT_SEVERITY_LABEL.major, description: "Part of the service is degraded." },
  critical: { label: INCIDENT_SEVERITY_LABEL.critical, description: "The service is down for many users." },
};

/**
 * The user-facing word for each incident lifecycle status, for status pickers
 * (`field.enum(values, { labels })`) and any surface that prints a status.
 */
export const INCIDENT_STATUS_LABELS: Readonly<Record<IncidentStatus, string>> = {
  investigating: "Investigating",
  identified: "Identified",
  fixing: "Fixing",
  monitoring: "Monitoring",
  resolved: "Resolved",
};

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
