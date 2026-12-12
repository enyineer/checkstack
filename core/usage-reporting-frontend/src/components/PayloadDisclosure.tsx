import React, { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn, focusRing, usePerformance } from "@checkstack/ui";
import type { ReportLevel } from "@checkstack/usage-reporting-common";
import { ReportPreview } from "./ReportPreview";

/**
 * "See exactly what would be sent": an expandable, read-only view of the
 * report for `level`. The preview is only requested once it is expanded.
 */
export function PayloadDisclosure({
  level,
}: {
  /** `undefined` (nothing chosen yet) disables the disclosure. */
  level: ReportLevel | undefined;
}): React.ReactElement {
  const { isLowPower } = usePerformance();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        disabled={level === undefined}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "inline-flex items-center gap-1 text-sm text-link hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline",
          focusRing,
        )}
      >
        <ChevronDown
          className={cn(
            "h-4 w-4",
            !isLowPower && "transition-transform",
            !open && "-rotate-90",
          )}
          aria-hidden
        />
        See exactly what would be sent
        {level === undefined && (
          <span className="text-xs text-muted-foreground">
            (pick a level first)
          </span>
        )}
      </button>
      <div id={panelId}>
        {open && level !== undefined && <ReportPreview level={level} />}
      </div>
    </div>
  );
}
