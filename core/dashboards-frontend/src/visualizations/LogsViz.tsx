import React, { useId, useMemo, useState } from "react";
import { ScrollText } from "lucide-react";
import type { LogEntry, VisualizationProps } from "@checkstack/dashboards-common";
import { RowButton, StatusGlyph, cn, statusKindStyles, getDisplayIntlZone, IdText, formatTime, NoValue } from "@checkstack/ui";
import { LOG_LEVEL_STATUS } from "../lib/palette";
import { LogsOptionsSchema, parseOptions } from "../lib/viz-options";
import { PanelMessage } from "../components/option-fields";
import { PanelNote } from "../components/PanelNote";
import { panelNote } from "../lib/series-names";

function timeLabel(ts: number): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString(undefined, { month: "2-digit", day: "2-digit", timeZone: getDisplayIntlZone() })} ${formatTime(d)}`;
}

const LogRow: React.FC<{ entry: LogEntry; showTime: boolean; wrap: boolean }> = ({
  entry,
  showTime,
  wrap,
}) => {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const attributes = Object.entries(entry.attributes ?? {});
  const levelStatus = LOG_LEVEL_STATUS[entry.level];
  return (
    <div className="border-b border-border/50 last:border-0">
      <RowButton
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={detailId}
        className="items-start gap-2 px-1.5 py-1 font-mono text-xs"
      >
        {/* Level glyph (error/fatal = down, warn = degraded; other levels
            carry no status and keep the column width with an empty box). */}
        <span className="mt-0.5 flex h-3.5 w-2 shrink-0 items-center" title={entry.level}>
          <StatusGlyph status={levelStatus} size={8} />
        </span>
        {showTime && (
          <span className="shrink-0 tabular-nums text-muted-foreground">{timeLabel(entry.ts)}</span>
        )}
        <span
          className={cn("w-10 shrink-0 uppercase", statusKindStyles[levelStatus].text)}
        >
          {entry.level === "unknown" ? <NoValue /> : entry.level}
        </span>
        <span className={cn("min-w-0 flex-1 text-foreground", wrap ? "whitespace-pre-wrap break-words" : "truncate")}>
          {entry.message}
        </span>
      </RowButton>
      {open && (
        <div id={detailId} className="space-y-1 bg-surface-inset px-6 py-2 font-mono text-xs">
          {!wrap && <p className="whitespace-pre-wrap break-words text-foreground">{entry.message}</p>}
          {entry.traceId && (
            <p>
              <span className="text-muted-foreground">trace_id </span>
              <IdText value={entry.traceId} />
            </p>
          )}
          {attributes.map(([k, v]) => (
            <p key={k} className="[overflow-wrap:anywhere]">
              <span className="text-muted-foreground">{k} </span>
              {v}
            </p>
          ))}
          {entry.omittedAttributes !== undefined && (
            <p className="text-muted-foreground">+{entry.omittedAttributes} more attributes</p>
          )}
        </div>
      )}
    </div>
  );
};

/** Log lines with severity rail, click to expand attributes. */
export const LogsViz: React.FC<VisualizationProps> = ({ frames, options: raw }) => {
  const options = parseOptions({ schema: LogsOptionsSchema, options: raw });
  const entries = useMemo(() => {
    const all = frames.flatMap((f) => (f.kind === "logs" ? f.entries : []));
    const dir = options.sortOrder === "desc" ? -1 : 1;
    return all.toSorted((a, b) => dir * (a.ts - b.ts));
  }, [frames, options.sortOrder]);

  if (entries.length === 0) {
    return (
      <PanelMessage
        icon={<ScrollText className="h-6 w-6" />}
        title="No log lines"
        description="Nothing matched in the selected time range."
      />
    );
  }
  const note = panelNote({ frames });
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="min-h-0 w-full flex-1 overflow-auto">
        {entries.map((e) => (
          <LogRow key={e.id} entry={e} showTime={options.showTime} wrap={options.wrapLines} />
        ))}
      </div>
      {note !== undefined && <PanelNote>{note}</PanelNote>}
    </div>
  );
};
