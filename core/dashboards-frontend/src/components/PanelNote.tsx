import type React from "react";
import { cn } from "@checkstack/ui";
import { PANEL_NOTE_PX } from "../lib/content-height";

/**
 * One line under a panel's content, e.g. "9 of 14 shown". `warning`: a part of
 * the data is missing, so what is drawn is not everything.
 */
export const PanelNote: React.FC<{
  children: string;
  tone?: "neutral" | "warning";
  className?: string;
}> = ({ children, tone = "neutral", className }) => (
  <p
    className={cn(
      "shrink-0 truncate px-1 text-xs leading-none",
      tone === "warning" ? "text-status-degraded-text" : "text-muted-foreground",
      className,
    )}
    style={{ height: PANEL_NOTE_PX, paddingTop: 4 }}
    title={children}
  >
    {children}
  </p>
);
