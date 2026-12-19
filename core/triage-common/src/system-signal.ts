import type {
  IconName,
  AccessRule,
  StatusKind,
  StatusOrNeutral,
} from "@checkstack/common";

/**
 * Severity tone of a dashboard {@link SystemSignal}. Drives the signal's colour,
 * its sort order in the overview (error before warn before info), and the
 * severity counts shown in the overview header.
 */
export type SystemSignalTone = "error" | "warn" | "info";

/**
 * One piece of "needs attention" state a plugin reports about a system for the
 * dashboard overview. A single source may emit several signals for one system
 * (e.g. two open incidents). The dashboard aggregates signals across ALL
 * plugins to decide which systems to surface, how to sort them (worst tone
 * first), what to count in the header, and renders each one as a deep-linking
 * row pointing at the page the issue originates from.
 */
export interface SystemSignal {
  /**
   * Stable id of the contributing source, e.g. "incident" / "slo" /
   * "healthcheck". Used to attribute and de-duplicate a source's
   * contribution.
   */
  source: string;
  /** Severity tone. */
  tone: SystemSignalTone;
  /**
   * The Porcelain status kind this signal represents (glyph + word). Optional
   * and additive: a tone alone cannot express maintenance, no data or paused,
   * so contributors set this to keep those through aggregation. Readers use
   * {@link signalStatusKind}, which falls back to the tone when it is absent.
   * Omitted for a neutral (no-glyph) signal such as a minor incident.
   */
  status?: StatusKind;
  /** Short label, e.g. "Critical incident". */
  label: string;
  /** Optional longer context, e.g. the incident title or "2 of 3 checks failing". */
  detail?: string;
  /**
   * Deep link (resolved route path) to where the issue originates. Omit when
   * there is no more specific page than the system itself.
   */
  href?: string;
  /**
   * Access rule required to view {@link href}'s target page. When set, the
   * dashboard renders the signal as a LINK only if the user satisfies this rule,
   * and as plain text otherwise - so a user is never offered a link that would
   * immediately hit "Access Denied". Omit only when the target needs no specific
   * permission (the link is then always rendered).
   */
  accessRule?: AccessRule;
  /** ISO timestamp the signal started — shown as a "since" hint and used as a sort tie-break. */
  since?: string;
  /** Lucide icon name (PascalCase), rendered by `@checkstack/ui`'s `DynamicIcon`. */
  iconName?: IconName;
}

/**
 * The status kind a signal stands for: its explicit {@link SystemSignal.status}
 * when set, otherwise derived from the tone (error = down, warn = degraded,
 * info = neutral, no glyph).
 */
export function signalStatusKind({
  signal,
}: {
  signal: Pick<SystemSignal, "status" | "tone">;
}): StatusOrNeutral {
  if (signal.status) return signal.status;
  switch (signal.tone) {
    case "error": {
      return "down";
    }
    case "warn": {
      return "degraded";
    }
    default: {
      return "neutral";
    }
  }
}

/**
 * The per-system-id signal map the shared signal derivers return. Systems absent
 * from the map have no signal from that source (healthy as far as it is
 * concerned). Triage backends convert these to issues with `signalToDraft`.
 */
export type SystemSignalsMap = Record<string, SystemSignal[]>;
