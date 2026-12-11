import React from "react";
import type { IaBadgeSlot, SlotContext } from "@checkstack/frontend-api";
import { NavBadge } from "@checkstack/ui";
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
  const label = `${data.unacknowledged} ${
    data.unacknowledged === 1 ? "system needs" : "systems need"
  } attention`;
  return (
    <NavBadge
      count={data.unacknowledged}
      status={data.worstStatus ?? "neutral"}
      label={label}
      mode={mode}
    />
  );
};
