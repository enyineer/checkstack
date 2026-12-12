import * as React from "react";
import { cn } from "../utils";
import type { StatusOrNeutral } from "@checkstack/common";
import { StatusGlyph } from "./status/StatusGlyph";
import { statusKindStyles } from "./status/status-styles";

/**
 * The one status pill, Porcelain style: a status glyph and a word, no tinted
 * fill, no dot. Status reads by SHAPE and words - never by colour alone. A
 * thin wrapper over the one status model (`StatusKind` / `StatusOrNeutral` from
 * `@checkstack/common`): `status` picks the glyph and hue, and `"neutral"` is a
 * word only.
 *
 * This replaces six near-identical local copies (announcements, incidents,
 * maintenance, health checks, notifications, script packages) plus a couple of
 * inline chips, which differed only in whether they took `label` or `children`,
 * whether they forwarded `className`, and whether they set `shrink-0`. They
 * agreed on everything that matters, which is why they collapse cleanly here.
 *
 * Domain plugins should keep their own thin wrapper that maps a domain value to
 * a status and label (`getIncidentSeverityBadge`, `HealthStatusPill`, ...) and
 * render this underneath - the mapping is domain knowledge, the chip is not.
 *
 * ## At most ONE coloured dimension per row
 *
 * A record often carries two: an URGENCY (severity, impact - "how bad is
 * this") and a LIFECYCLE (status, state - "where is it in its process").
 * Colouring both puts two competing scales on one line, where a red
 * "Investigating" beside an amber "Major" reads as a contradiction rather than
 * as two independent facts. So:
 *
 * - A domain with BOTH gives hue to the urgency - the pill, the row's leading
 *   dot - and states the lifecycle in words on a NEUTRAL pill (no dot: with no
 *   hue to encode, a grey dot adds nothing). Incidents and announcements are
 *   both this shape, and the public status page renders incidents this way.
 * - A domain with only ONE dimension gives it the hue. Maintenance has no
 *   severity, so its lifecycle is coloured - nothing competes with it. The same
 *   goes for health checks, SLOs and gitops syncs.
 *
 * The AGGREGATE view is the exception: a stat card that IS a lifecycle bucket
 * (the announcements strip) is coloured by lifecycle, because there is no
 * urgency on a count to compete with.
 */
export interface StatusPillProps {
  /**
   * The status kind, or `"neutral"` for a state that deliberately carries NO
   * hue and is read from its label alone.
   *
   * Reach for `"neutral"` when the row already spends its colour on a more
   * important dimension: an incident's lifecycle is neutral because its
   * SEVERITY owns the row's hue (see "at most one coloured dimension per row"
   * above). The neutral variant drops the dot - with no hue to encode, a grey
   * dot adds nothing.
   */
  status: StatusOrNeutral;
  /**
   * `md` (default) is the standard row/table chip. `sm` is for dense contexts -
   * a public status-page event card, a widget list - where the standard chip
   * crowds the line.
   */
  size?: "sm" | "md";
  className?: string;
  children: React.ReactNode;
}

const SIZE_CLASS = {
  md: "gap-1.5 text-xs",
  sm: "gap-1 text-[11px]",
} as const;

export function StatusPill({
  status,
  size = "md",
  className,
  children,
}: StatusPillProps): React.ReactElement {
  // `shrink-0` unconditionally: a pill squashed by a greedy sibling is
  // unreadable, and its text is the accessible encoding of the status.
  return (
    <span
      data-status={status}
      className={cn(
        "inline-flex shrink-0 items-center rounded font-medium",
        SIZE_CLASS[size],
        statusKindStyles[status].text,
        className,
      )}
    >
      <StatusGlyph status={status} size={size === "sm" ? 8 : 10} />
      {children}
    </span>
  );
}
