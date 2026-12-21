import { StatusBadge, CopyableValue, Button, ResultValue, cn } from "@checkstack/ui";
import { ChevronRight, Tag, Wand2 } from "lucide-react";
import { ExtensionSlot } from "@checkstack/frontend-api";
import {
  logSeverityToKind,
  LogEventDetailSlot,
  type LogEvent,
} from "@checkstack/logstream-common";
import { severityBandLabel } from "../lib/severity-tone";
import { logTimeParts } from "../lib/log-time";
import { PatternTemplate } from "./PatternTemplate";

export interface LogEventRowProps {
  event: LogEvent;
  expanded: boolean;
  onToggle: () => void;
  /** Template for the event's pattern, if resolved (shown as a filter chip). */
  patternTemplate?: string;
  /** Filter the explorer to this event's pattern. */
  onFilterPattern?: (patternId: string) => void;
  /**
   * Whether the viewer may author a pattern (the create verdict, resolved ONCE
   * by the parent and passed down - never a per-row access hook, so the
   * virtualized list stays cheap; see `.claude/rules/performance.md`).
   */
  canCreatePattern?: boolean;
  /** Open the pattern builder seeded from this line. */
  onCreatePattern?: () => void;
}

/**
 * One monospace log line in the explorer. Collapsed: severity, timestamp and a
 * one-line truncated body. Expanded: full body, attributes JSON, trace/span ids
 * and a pattern chip that filters the explorer. Rows are dynamically measured
 * by the surrounding `VirtualList`, so expansion re-flows cleanly.
 */
export function LogEventRow({
  event,
  expanded,
  onToggle,
  patternTemplate,
  onFilterPattern,
  canCreatePattern,
  onCreatePattern,
}: LogEventRowProps) {
  const time = logTimeParts({ ts: event.ts });
  return (
    <div className="border-b border-border/60 bg-card">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-start gap-2 px-2 py-1.5 text-left transition-colors hover:bg-surface-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <ChevronRight
          className={cn(
            "mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-90",
          )}
          aria-hidden
        />
        {/* Fixed width: "Info" has no glyph, "Error" has one, and the
            timestamp column must not jump between rows. */}
        <span className="mt-px inline-flex w-20 shrink-0">
          <StatusBadge
            status={logSeverityToKind({ band: event.band })}
            label={severityBandLabel(event.band)}
          />
        </span>
        <time
          dateTime={new Date(event.ts).toISOString()}
          className="mt-0.5 shrink-0 font-mono text-xs tabular-nums text-muted-foreground"
        >
          {/* The date is left out on a phone: the message needs the room. */}
          <span className="hidden sm:inline">{time.date}, </span>
          {time.time}
        </time>
        <span
          className={cn(
            "min-w-0 flex-1 font-mono text-xs text-foreground",
            expanded ? "whitespace-pre-wrap break-words" : "truncate",
          )}
        >
          {event.body}
        </span>
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-border/40 px-3 py-3 pl-8">
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">
              Body
            </span>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface-inset p-2 font-mono text-xs text-foreground">
              {event.body}
            </pre>
          </div>

          {canCreatePattern && onCreatePattern && (
            <Button
              variant="secondary"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onCreatePattern();
              }}
            >
              <Wand2 className="size-4" />
              Create pattern from this line
            </Button>
          )}

          {event.patternId && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Pattern
              </span>
              {patternTemplate ? (
                <PatternTemplate template={patternTemplate} />
              ) : (
                <span className="text-xs text-muted-foreground">Pattern no longer available</span>
              )}
              {onFilterPattern && (
                <button
                  type="button"
                  onClick={() => onFilterPattern(event.patternId!)}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-xs text-link transition-colors hover:bg-hover"
                >
                  <Tag className="size-3" aria-hidden />
                  Filter to pattern
                </button>
              )}
            </div>
          )}

          {(event.traceId || event.spanId) && (
            <div className="flex flex-wrap gap-4">
              {event.traceId && (
                <div className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Trace id
                  </span>
                  <CopyableValue value={event.traceId} label="Trace id" />
                </div>
              )}
              {event.spanId && (
                <div className="space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Span id
                  </span>
                  <CopyableValue value={event.spanId} label="Span id" />
                </div>
              )}
            </div>
          )}

          {event.attributes && Object.keys(event.attributes).length > 0 && (
            <div className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">
                Attributes
              </span>
              <ResultValue value={event.attributes} label="Attributes" hideLabel />
            </div>
          )}

          {/* Per-event fillers (e.g. tracestream's "View trace" jump). This
              mounts only inside the SINGLE expanded row, not per virtualized
              row, so the per-row slot cost rule does not apply here. `event`
              comes straight from the query cache (referentially stable). */}
          <ExtensionSlot slot={LogEventDetailSlot} context={{ event }} />
        </div>
      )}
    </div>
  );
}
