import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn, ResultValue } from "@checkstack/ui";
import { buildPreviewDetails } from "@checkstack/ai-common";
import type { FieldDiff, PreviewDetail } from "../lib/stream-parser";
import { DiffView } from "./DiffView";
import { toolCardInset } from "./tool-card-styles";

/**
 * The readable body of a confirm / applied card. An update shows its before ->
 * after diff; anything else shows readable rows (names, labels, the real
 * target) from the backend's `details`, or rows derived from the payload when a
 * card carries none. The raw JSON is never the default: it sits behind "Raw".
 */
export function ProposalPreview({
  heading,
  details,
  diff,
  raw,
}: {
  heading: string;
  details?: PreviewDetail[];
  diff?: FieldDiff[];
  /** The payload (confirm) or result (applied), shown only behind "Raw". */
  raw: unknown;
}) {
  const [showRaw, setShowRaw] = useState(false);
  const hasDiff = diff !== undefined && diff.length > 0;
  const rows =
    details && details.length > 0 ? details : buildPreviewDetails({ value: raw });
  const hasRaw = raw !== undefined && raw !== null;
  if (!hasDiff && rows.length === 0 && !hasRaw) return null;

  return (
    <div className={cn(toolCardInset, "overflow-hidden")}>
      <div className="flex items-center justify-between gap-2 px-2 pt-2">
        <p className="text-xs font-medium text-muted-foreground">{heading}</p>
        {hasRaw ? (
          <button
            type="button"
            className="inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground"
            aria-expanded={showRaw}
            onClick={() => setShowRaw((open) => !open)}
          >
            {showRaw ? (
              <ChevronDown className="h-3 w-3" aria-hidden />
            ) : (
              <ChevronRight className="h-3 w-3" aria-hidden />
            )}
            Raw
          </button>
        ) : null}
      </div>
      {hasDiff ? (
        <div className="max-h-72 overflow-auto p-2 pt-1">
          <DiffView diff={diff} />
        </div>
      ) : rows.length > 0 ? (
        <dl className="grid max-h-72 grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 overflow-auto p-2 pt-1 text-xs">
          {rows.map((row, index) => (
            <PreviewRow key={`${row.label}-${index}`} row={row} />
          ))}
        </dl>
      ) : null}
      {showRaw && hasRaw ? (
        <ResultValue value={raw} label="Raw" hideLabel className="m-2 mt-1" />
      ) : null}
    </div>
  );
}

function PreviewRow({ row }: { row: PreviewDetail }) {
  return (
    <>
      <dt className="break-words text-muted-foreground">{row.label}</dt>
      <dd className="min-w-0 text-foreground">
        {row.multiline ? (
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-surface px-1.5 py-1 font-mono text-[11px]">
            {row.value}
          </pre>
        ) : (
          <span className="break-words">{row.value}</span>
        )}
      </dd>
    </>
  );
}
