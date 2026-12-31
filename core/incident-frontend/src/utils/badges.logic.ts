import { IncidentSeverityEnum, incidentSeverityLabel } from "@checkstack/incident-common";
import type {
  IncidentStatus,
  IncidentSeverity,
  IncidentHealthOverride,
} from "@checkstack/incident-common";
import { STATUS_WORD, type StatusOrNeutral } from "@checkstack/common";

/**
 * Pure mapping from incident status/severity to the shared, colorblind-safe
 * status model (`StatusOrNeutral` from `@checkstack/common`), the same one
 * every plugin uses; the type import is erased at runtime, so this module stays
 * free of React.
 *
 * Status is carried by the glyph + word (`StatusBadge`), never by color alone.
 */
/**
 * Impact rank for incident severity: highest impact sorts first (lowest
 * number), mirroring the severity badge/dot order. Derived from the raw enum
 * so table sorting matches urgency instead of alphabetical order.
 */
export const incidentSeverityRank: Record<IncidentSeverity, number> = {
  critical: 0,
  major: 1,
  minor: 2,
};

/**
 * Lifecycle rank for incident status: active/open stages sort before resolved,
 * following the incident lifecycle (investigating -> ... -> resolved). Derived
 * from the raw enum so ascending sort surfaces the most urgent first.
 */
export const incidentStatusRank: Record<IncidentStatus, number> = {
  investigating: 0,
  identified: 1,
  fixing: 2,
  monitoring: 3,
  resolved: 4,
};

/**
 * Maps an incident status to its human label - and deliberately NOT to a status kind.
 *
 * An incident carries two dimensions, and at most one may own hue. Severity
 * answers "how bad is this" and is the thing a reader scans for, so it keeps the
 * color; the lifecycle is stated in words on a neutral pill. Returning a status
 * here would be dead weight that invites re-coloring the status later and
 * putting two competing scales back on one line.
 *
 * The public status page has always rendered this incident the same way -
 * severity tinted, status on a muted chip.
 */
export function presentIncidentStatus(status: IncidentStatus): {
  label: string;
} {
  switch (status) {
    case "investigating": {
      return { label: "Investigating" };
    }
    case "identified": {
      return { label: "Identified" };
    }
    case "fixing": {
      return { label: "Fixing" };
    }
    case "monitoring": {
      return { label: "Monitoring" };
    }
    case "resolved": {
      return { label: "Resolved" };
    }
    default: {
      return { label: status };
    }
  }
}

/** Maps an incident severity to its status + human label. */
export function presentIncidentSeverity(severity: IncidentSeverity): {
  status: StatusOrNeutral;
  label: string;
} {
  switch (severity) {
    case "critical": {
      return { status: "down", label: incidentSeverityLabel({ severity }) };
    }
    case "major": {
      return { status: "degraded", label: incidentSeverityLabel({ severity }) };
    }
    case "minor": {
      // The stored value stays `minor`; it is PRESENTED as "Informational".
      // Informational is neutral (no status hue).
      return { status: "neutral", label: incidentSeverityLabel({ severity }) };
    }
    default: {
      return { status: "nodata", label: severity };
    }
  }
}

/** Maps an incident health override to its status + human label. */
export function presentIncidentHealthOverride(
  healthOverride: IncidentHealthOverride,
): {
  status: StatusOrNeutral;
  label: string;
} {
  switch (healthOverride) {
    case "unhealthy": {
      // The glossary word of the status the override sets (UX critic M1).
      return { status: "down", label: STATUS_WORD.down };
    }
    case "degraded": {
      return { status: "degraded", label: STATUS_WORD.degraded };
    }
    default: {
      return { status: "nodata", label: healthOverride };
    }
  }
}

/**
 * The severity word of a status page entry. The page sends it; an entry without
 * one is worded here, never shown as it is stored.
 */
export function publicSeverityLabel({
  severity,
  severityLabel,
}: {
  severity: string;
  severityLabel?: string;
}): string {
  if (severityLabel) return severityLabel;
  const known = IncidentSeverityEnum.safeParse(severity);
  return known.success ? incidentSeverityLabel({ severity: known.data }) : "Unknown";
}
