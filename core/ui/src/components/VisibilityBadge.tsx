import React from "react";
import { Lock, Eye } from "lucide-react";
import { cn } from "../utils";

/**
 * A small chip marking a non-public status update or link (incidents,
 * maintenances). Renders nothing for `public` items (the default, no chip
 * needed) so the timeline/link list stays quiet; `logged_in` and `internal` items get an eye / lock glyph plus a label
 * so the restricted audience reads by icon + words, not color alone.
 *
 * Accepts a plain string so it can be reused as a `renderBadge` callback (which
 * hands back the raw visibility value) without a cast.
 */
export const VisibilityBadge: React.FC<{ visibility: string }> = ({
  visibility,
}) => {
  if (visibility !== "internal" && visibility !== "logged_in") return null;
  const isInternal = visibility === "internal";
  const Icon = isInternal ? Lock : Eye;
  const label = isInternal ? "Internal" : "Logged in";
  return (
    <span
      className={cn(
        // The label stays on the foreground colour so 10px text keeps AA
        // contrast on the tinted chip in both themes; the glyph carries the hue.
        "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium text-foreground",
        isInternal ? "bg-status-warn/10" : "bg-status-info/10",
      )}
      title={
        isInternal
          ? "Internal note - visible only to managers"
          : "Visible only to logged-in users"
      }
    >
      <Icon
        className={cn("h-3 w-3", isInternal ? "text-status-warn" : "text-status-info")}
        aria-hidden
      />
      {label}
    </span>
  );
};
