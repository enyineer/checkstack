import * as React from "react";
import type { StatusOrNeutral } from "@checkstack/common";
import { cn } from "../../utils";
import { StatusGlyph, statusWord } from "./StatusGlyph";
import { statusKindStyles } from "./status-styles";

export interface StatusBadgeProps {
  /** The status to show. `neutral` renders the word alone, in muted ink. */
  status: StatusOrNeutral;
  /** The word next to the glyph. Defaults to the status word ("Up", "Down", ...). */
  label?: string;
  /** `sm` = 12px text / 8px glyph, `md` (default) = 13px text / 10px glyph. */
  size?: "sm" | "md";
  /** Draw a 1px hairline box around the badge (for dense table cells). */
  bordered?: boolean;
  className?: string;
}

/**
 * Glyph + word. The Porcelain way to show a status anywhere a word fits: the
 * glyph shape and the word carry the meaning together, the colour only
 * reinforces it. No tinted background, no pill.
 *
 * A plugin keeps its own thin mapping from a domain value to a status and a
 * word (`getIncidentSeverityBadge`, `HealthStatusPill`, ...) and renders this:
 * the mapping is domain knowledge, the look is not.
 *
 * ## At most ONE colored dimension per row
 *
 * A record often carries two: an URGENCY (severity, "how bad is this") and a
 * LIFECYCLE (state, "where is it in its process"). Coloring both puts two
 * scales on one line, where a red "Investigating" beside an amber "Major" reads
 * as a contradiction. So:
 *
 * - A domain with BOTH gives the color to the urgency (the badge, the row's
 *   leading dot) and shows the lifecycle as a word with `status="neutral"`.
 *   Incidents and announcements are this shape.
 * - A domain with only ONE dimension gives it the color. Maintenance has no
 *   severity, so its lifecycle is colored. The same goes for health checks,
 *   SLOs and GitOps syncs.
 *
 * A count card that IS a lifecycle bucket is colored by lifecycle: a count has
 * no urgency to compete with.
 */
export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  label,
  size = "md",
  bordered = false,
  className,
}) => {
  const word = label ?? statusWord({ status });
  return (
    <span
      data-status={status}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-medium leading-none",
        size === "sm" ? "text-xs" : "text-sm",
        statusKindStyles[status].text,
        bordered && "rounded border border-border bg-card px-1.5 py-1",
        className,
      )}
    >
      <StatusGlyph status={status} size={size === "sm" ? 8 : 10} />
      <span>{word}</span>
    </span>
  );
};
