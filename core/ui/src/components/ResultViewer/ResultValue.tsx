import { useId, useState } from "react";
import { cn } from "../../utils";
import { Button } from "../Button";
import { ValueSectionView } from "./SectionViews";
import type { ResultPick, ResultViewerMode } from "./types";

export interface ResultValueProps {
  /** The structured value to show (JSON-like). */
  value: unknown;
  /** What the value is ("Attributes", "Example response"). */
  label: string;
  /** Hide the label row (the host already titles the value). */
  hideLabel?: boolean;
  mode?: ResultViewerMode;
  onPick?: (pick: ResultPick) => void;
  /** Start in the raw (pretty-printed text) view. */
  defaultRaw?: boolean;
  className?: string;
}

/**
 * A structured value without a verdict: the ResultViewer's value tree (typed
 * colors, filter, copy, virtualized, keyboard tree) and its Raw toggle, for
 * data that is not a test result (artifact data, log attributes, AI payloads,
 * example responses, previews). Use `ResultViewer` when there is a verdict.
 * Carries its own opaque surface.
 */
export function ResultValue({
  value,
  label,
  hideLabel,
  mode = "inspect",
  onPick,
  defaultRaw = false,
  className,
}: ResultValueProps) {
  const viewerId = useId();
  const [raw, setRaw] = useState(defaultRaw);
  return (
    <div className={cn("rounded-md border border-border bg-card p-2", className)} data-result-value="">
      <div className="mb-1 flex items-center gap-2">
        {!hideLabel && <span className="text-xs font-medium text-muted-foreground">{label}</span>}
        <Button
          size="sm"
          variant={raw ? "secondary" : "ghost"}
          className="ml-auto h-6 px-2 text-xs"
          aria-pressed={raw}
          onClick={() => setRaw((current) => !current)}
        >
          Raw
        </Button>
      </div>
      <ValueSectionView
        section={{ kind: "value", id: "value", label, value }}
        viewerId={viewerId}
        mode={mode}
        {...(onPick ? { onPick } : {})}
        forceRaw={raw}
      />
    </div>
  );
}
