import React from "react";
import type { StatusOrNeutral } from "@checkstack/common";
import { cn } from "../../utils";
import { StatusGlyph } from "./StatusGlyph";
import { statusKindStyles } from "./status-styles";

export interface NavBadgeProps {
  /** How many things need attention. Nothing renders at zero. */
  count: number;
  /** Worst status of what is counted: drives the glyph and colour. */
  status: StatusOrNeutral;
  /** Accessible name, e.g. "3 open incidents". */
  label: string;
  /** The collapsed rail has no room for a number: a glyph only. */
  mode: "docked" | "rail";
}

/**
 * The one sidebar count badge (UX critic L8): status glyph plus a monospace
 * count in the status colour; a lone glyph on the rail. Every IA nav badge
 * renders through it, so Home and Incidents look alike.
 */
export const NavBadge: React.FC<NavBadgeProps> = ({ count, status, label, mode }) => {
  if (count <= 0) return null;
  if (mode === "rail") {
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
      {count}
    </span>
  );
};
