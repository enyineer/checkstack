import type { StatusOrNeutral } from "@checkstack/common";
import {
  Timeline,
  TimelineDot,
  StatusGlyph,
  formatDateTime,
  cn,
  statusKindStyles,
} from "@checkstack/ui";
import {
  logEventToKind,
  type ImportantEvent,
} from "@checkstack/logstream-common";
import { importantEventVisual } from "../lib/severity-tone";

/** Dot background: a quiet surface, with the status hue carried by the icon. */
const dotClass = (status: StatusOrNeutral): string =>
  cn("bg-secondary", statusKindStyles[status].text);

export interface ImportantEventsTimelineProps {
  events: ImportantEvent[];
  /** Clicking an event deep-links into Explore, pre-filtered to its pattern. */
  onEventClick?: (event: ImportantEvent) => void;
}

/**
 * The viewer's important-events timeline: new patterns, error spikes, silence
 * and recoveries, each with a type-specific icon and status. Clicking an event
 * jumps to the explorer pre-filtered to the event's pattern and time.
 */
/** `Timeline` requires a `date` field; carry the event's `ts` as that field. */
type TimelineEvent = ImportantEvent & { date: Date };

export function ImportantEventsTimeline({
  events,
  onEventClick,
}: ImportantEventsTimelineProps) {
  const items: TimelineEvent[] = events.map((e) => ({ ...e, date: e.ts }));
  return (
    <Timeline
      items={items}
      sortOrder="desc"
      emptyTitle="No important events yet"
      emptyDescription="New patterns, error spikes and silence periods will appear here."
      maxHeight="max-h-[28rem]"
      renderDot={(event) => {
        const { icon: Icon, status } = importantEventVisual(event.type);
        // Positioning comes from TimelineDot so this dot cannot drift off the
        // rail; only the status is decided here.
        return (
          <TimelineDot className={dotClass(status)}>
            <Icon className="size-3.5" aria-hidden />
          </TimelineDot>
        );
      }}
      renderItem={(event) => {
        const { label } = importantEventVisual(event.type);
        const clickable = !!onEventClick;
        return (
          <div
            className={cn(
              "rounded-lg border bg-card p-3",
              clickable &&
                "cursor-pointer transition-colors hover:bg-surface-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable ? () => onEventClick(event) : undefined}
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onEventClick(event);
                    }
                  }
                : undefined
            }
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">{event.title}</span>
              <span className="inline-flex items-center">
                <StatusGlyph status={logEventToKind({ type: event.type })} />
                <span className="sr-only">{label}</span>
              </span>
            </div>
            <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
              {formatDateTime(event.ts)}
            </span>
          </div>
        );
      }}
    />
  );
}
