import React from "react";
import { AlertCircle, ListChecks } from "lucide-react";
import {
  Button,
  ListboxOption,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@checkstack/ui";
import type { BlockingIssue } from "../editor/blocking-issues";
import { describeBlockersSummary } from "../editor/validation-visibility";

export interface SaveBlockersSummaryProps {
  /** Ordered list of everything blocking the Save button. */
  blockers: BlockingIssue[];
  /**
   * Navigate to / focus the surface that owns a blocker. Wired by the page to
   * focus the offending field or reveal the definition editor.
   */
  onResolve: (blocker: BlockingIssue) => void;
  /** True once the user attempted to save: switches to the warning style. */
  submitted?: boolean;
}

/**
 * Compact "N things to finish before saving" affordance shown next to the
 * Save button while the automation is incomplete. Neutral for an untouched
 * draft; a warning ("N issues to fix") only after a save attempt. Each row links to the offending field /
 * section so a greyed-out Save is never a dead end.
 *
 * Renders nothing when there are no blockers, so the page can drop it next to
 * Save unconditionally.
 */
export const SaveBlockersSummary: React.FC<SaveBlockersSummaryProps> = ({
  blockers,
  onResolve,
  submitted = false,
}) => {
  const [open, setOpen] = React.useState(false);
  if (blockers.length === 0) return null;

  const { label, heading, tone } = describeBlockersSummary({
    count: blockers.length,
    submitted,
  });
  const warning = tone === "warning";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className={
            warning
              ? "border-warning/60 text-warning hover:text-warning"
              : "text-muted-foreground"
          }
        >
          {warning ? (
            <AlertCircle className="mr-1 h-4 w-4" />
          ) : (
            <ListChecks className="mr-1 h-4 w-4" />
          )}
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b px-3 py-2 text-xs font-medium text-muted-foreground">
          {heading}
        </div>
        <div role="listbox" aria-label={heading} className="max-h-64 overflow-y-auto py-1">
          {blockers.map((blocker, index) => (
            <ListboxOption
              key={`${blocker.message}-${index}`}
              multiline
              icon={
                <AlertCircle className={warning ? "text-warning" : "text-muted-foreground"} />
              }
              className="items-start rounded-none px-3"
              onSelect={() => {
                setOpen(false);
                onResolve(blocker);
              }}
            >
              {blocker.message}
            </ListboxOption>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
};
