import { useState } from "react";
import { ArrowRight, Maximize2 } from "lucide-react";
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from "@checkstack/ui";
import type { AiChangeRow } from "@checkstack/ai-common";
import { SideBySideDiff } from "./SideBySideDiff";

/** One side of a change; a side that has no value says so. */
function Side({ value, side }: { value: string | undefined; side: "before" | "after" }) {
  if (value === undefined || value === "") {
    return <span className="text-muted-foreground">{side === "before" ? "Not set" : "Removed"}</span>;
  }
  return side === "before" ? (
    <del className="text-muted-foreground no-underline">{value}</del>
  ) : (
    <ins className="font-medium text-foreground no-underline">{value}</ins>
  );
}

function Rows({ changes }: { changes: ReadonlyArray<AiChangeRow> }) {
  return (
    <ul className="space-y-2.5 text-sm">
      {changes.map((change, index) => (
        <li key={`${change.label}-${index}`} className="space-y-0.5 [overflow-wrap:anywhere]">
          <p className="text-xs text-muted-foreground">{change.label}</p>
          {change.multiline ? (
            <SideBySideDiff before={change.before ?? ""} after={change.after ?? ""} />
          ) : (
            // Old and new below each other on a phone, beside each other from `sm`.
            <div className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-2">
              <Side value={change.before} side="before" />
              <span className="flex items-baseline gap-2">
                <ArrowRight className="size-3.5 shrink-0 self-center text-muted-foreground" aria-hidden />
                <span className="sr-only">becomes</span>
                <Side value={change.after} side="after" />
              </span>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * What an update changes, one row per field in the words of the screens:
 * "Runs every: 1 minute -> 2 minutes". Only a long text (a script) is compared
 * line by line, and only then there is a large view to open.
 */
export function ChangeList({ changes }: { changes: ReadonlyArray<AiChangeRow> }) {
  const [expanded, setExpanded] = useState(false);
  if (changes.length === 0) return null;
  const hasText = changes.some((change) => change.multiline);
  return (
    <div className="space-y-2">
      <Rows changes={changes} />
      {hasText ? (
        <>
          <Button type="button" variant="secondary" size="sm" onClick={() => setExpanded(true)}>
            <Maximize2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Open large view
          </Button>
          <Dialog open={expanded} onOpenChange={setExpanded}>
            <DialogContent size="full" className="flex max-h-[85dvh] flex-col overflow-hidden">
              <DialogHeader>
                <DialogTitle>Proposed changes</DialogTitle>
              </DialogHeader>
              <div className="flex-1 overflow-auto pr-1">
                <Rows changes={changes} />
              </div>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}
