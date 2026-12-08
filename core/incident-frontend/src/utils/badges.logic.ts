import { incidentSeverityLabel } from "@checkstack/incident-common";
import type {
  IncidentStatus,
  IncidentSeverity,
  IncidentHealthOverride,
} from "@checkstack/incident-common";
import type { StatusPillTone as StatusTone } from "@checkstack/ui";

/**
 * Pure mapping from incident status/severity to the shared, colorblind-safe
 * status tones. `StatusTone` is hoisted into `@checkstack/ui` so both this
 * plugin and maintenance use ONE tone set; the type import is erased at
 * runtime, so this module stays free of React.
 *
 * Status is carried by the glyph + word (`StatusPill`), never by colour alone.
 */
export type { StatusPillTone as StatusTone } from "@checkstack/ui";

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
 * Maps an incident status to its human label - and deliberately NOT to a tone.
 *
 * An incident carries two dimensions, and at most one may own hue. Severity
 * answers "how bad is this" and is the thing a reader scans for, so it keeps the
 * colour; the lifecycle is stated in words on a neutral pill. Returning a tone
 * here would be dead weight that invites re-colouring the status later and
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

/** Maps an incident severity to its triad tone + human label. */
export function presentIncidentSeverity(severity: IncidentSeverity): {
  tone: StatusTone;
  label: string;
} {
  switch (severity) {
    case "critical": {
      return { tone: "down", label: incidentSeverityLabel({ severity }) };
    }
    case "major": {
      return { tone: "warn", label: incidentSeverityLabel({ severity }) };
    }
    case "minor": {
      // The stored value stays `minor`; it is PRESENTED as "Informational".
      // The `info` pill tone maps to the neutral status kind (no status hue).
      return { tone: "info", label: incidentSeverityLabel({ severity }) };
    }
    default: {
      return { tone: "unknown", label: severity };
    }
  }
}

/** Maps an incident health override to its triad tone + human label. */
export function presentIncidentHealthOverride(
  healthOverride: IncidentHealthOverride,
): {
  tone: StatusTone;
  label: string;
} {
  switch (healthOverride) {
    case "unhealthy": {
      return { tone: "down", label: "Unhealthy" };
    }
    case "degraded": {
      return { tone: "warn", label: "Degraded" };
    }
    default: {
      return { tone: "unknown", label: healthOverride };
    }
  }
}
