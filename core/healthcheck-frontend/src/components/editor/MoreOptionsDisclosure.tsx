import React from "react";
import { ChevronRight } from "lucide-react";
import { cn, focusRing } from "@checkstack/ui";

/**
 * The editor's ONE "More options": the check's and its items' optional
 * fields. Collapsed, it names the changed values so nothing set there is
 * hidden; it starts open when something in it differs from its default.
 * No animation, so nothing to gate on `usePerformance`.
 */
export function MoreOptionsDisclosure({
  id,
  changed,
  children,
}: {
  id: string;
  changed: ReadonlyArray<string>;
  children: React.ReactNode;
}): React.ReactElement {
  const [open, setOpen] = React.useState(() => changed.length > 0);
  const contentId = `${id}-content`;
  return (
    <div id={id} className="scroll-mt-20 rounded-md border border-border bg-card">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen(!open)}
        className={cn(focusRing, "flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium")}
      >
        <ChevronRight aria-hidden className={cn("h-4 w-4 shrink-0", open && "rotate-90")} />
        <span>More options</span>
        {!open && changed.length > 0 && (
          <span className="truncate text-xs font-normal text-muted-foreground">Changed: {changed.join(", ")}</span>
        )}
      </button>
      {/* Kept mounted while collapsed so the forms keep their touched state. */}
      <div id={contentId} hidden={!open} className="space-y-6 border-t border-border px-3 py-4">
        {children}
      </div>
    </div>
  );
}
