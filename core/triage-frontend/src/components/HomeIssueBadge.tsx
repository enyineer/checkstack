import React from "react";
import type { IaBadgeSlot, SlotContext } from "@checkstack/frontend-api";
import { StatusGlyph, statusKindStyles, cn } from "@checkstack/ui";
import { useIssueCount } from "../hooks/useIssueCount";

/**
 * The Home entry's sidebar badge: how many systems have problems nobody has
 * acknowledged yet, in the user's chosen scope (snoozed ones excluded). The
 * glyph and colour follow the worst visible status. Renders nothing at zero.
 */
export const HomeIssueBadge: React.FC<SlotContext<typeof IaBadgeSlot>> = ({
  mode,
}) => {
  const { data } = useIssueCount();
  if (!data || data.unacknowledged === 0) return null;
  const status = data.worstStatus ?? "neutral";
  const label = `${data.unacknowledged} ${
    data.unacknowledged === 1 ? "system needs" : "systems need"
  } attention`;
  if (mode === "rail" && status !== "neutral") {
    // The rail has no room for a count: a glyph mark with an accessible name.
    return <StatusGlyph status={status} size={8} label={label} />;
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 font-mono text-xs numeric",
        statusKindStyles[status].text,
      )}
      aria-label={label}
      title={label}
    >
      {status !== "neutral" && <StatusGlyph status={status} size={8} />}
      {data.unacknowledged}
    </span>
  );
};
