import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button, CodeBlock, FactList, cn, ResultValue } from "@checkstack/ui";
import {
  buildPreviewDetails,
  type AiChangeRow,
  type AiPreviewDetail,
} from "@checkstack/ai-common";
import { ChangeList } from "./ChangeList";
import { toolCardInset } from "./tool-card-styles";

/**
 * The readable body of a confirm / applied card. An update shows what
 * changes, field by field; anything else shows readable rows (names, labels, the real
 * target) from the backend's `details`, or rows derived from the payload when a
 * card carries none. The raw JSON is never the default: it sits behind "Raw".
 */
export function ProposalPreview({
  heading,
  details,
  changes,
  raw,
}: {
  heading: string;
  details?: AiPreviewDetail[];
  changes?: AiChangeRow[];
  /** The payload (confirm) or result (applied), shown only behind "Raw". */
  raw: unknown;
}) {
  const [showRaw, setShowRaw] = useState(false);
  const hasChanges = changes !== undefined && changes.length > 0;
  const rows =
    details && details.length > 0 ? details : buildPreviewDetails({ value: raw });
  const hasRaw = raw !== undefined && raw !== null;
  if (!hasChanges && rows.length === 0 && !hasRaw) return null;

  return (
    <div className={cn(toolCardInset, "overflow-hidden")}>
      <div className="flex items-center justify-between gap-2 px-2 pt-2">
        <p className="text-xs font-medium text-muted-foreground">{heading}</p>
        {hasRaw ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-0.5 px-1.5 text-muted-foreground"
            aria-expanded={showRaw}
            onClick={() => setShowRaw((open) => !open)}
          >
            {showRaw ? (
              <ChevronDown className="h-3 w-3" aria-hidden />
            ) : (
              <ChevronRight className="h-3 w-3" aria-hidden />
            )}
            Raw
          </Button>
        ) : null}
      </div>
      {hasChanges ? (
        <div className="max-h-72 overflow-auto p-2 pt-1">
          <ChangeList changes={changes} />
        </div>
      ) : rows.length > 0 ? (
        <div className="max-h-72 overflow-auto p-2 pt-1">
          <FactList
            size="sm"
            labelWidth="10rem"
            facts={rows.map((row, index) => ({
              key: `${row.label}-${index}`,
              label: row.label,
              value: row.multiline ? (
                <CodeBlock
                  code={row.value}
                  ariaLabel={row.label}
                  maxHeight="sm"
                  wrap
                />
              ) : (
                row.value
              ),
            }))}
          />
        </div>
      ) : null}
      {showRaw && hasRaw ? (
        <ResultValue value={raw} label="Raw" hideLabel className="m-2 mt-1" />
      ) : null}
    </div>
  );
}
