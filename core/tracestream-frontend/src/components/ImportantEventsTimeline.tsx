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
  traceEventToKind,
  type ImportantEvent,
} from "@checkstack/tracestream-common";
import { importantEventVisual } from "../lib/event-visual";

/** Dot background: a quiet surface, with the status hue carried by the icon. */
const dotClass = (status: StatusOrNeutral): string =>
  cn("bg-secondary", statusKindStyles[status].text);

export interface ImportantEventsTimelineProps {
  events: ImportantEvent[];
}

/** `Timeline` requires a `date` field; carry the event's `ts` as that field. */
type TimelineEvent = ImportantEvent & { date: Date };

/**
 * The viewer's important-events timeline: silence/recovery, rate limiting and
 * span/service/operation-cap overflows, each with a type-specific icon and status.
 */
export function ImportantEventsTimeline({
  events,
}: ImportantEventsTimelineProps) {
  const items: TimelineEvent[] = events.map((e) => ({ ...e, date: e.ts }));
  return (
    <Timeline
      items={items}
      sortOrder="desc"
      emptyTitle="No important events yet"
      emptyDescription="Silence periods, rate limiting and span/service/operation-cap overflows will appear here."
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
        return (
          <div className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">{event.title}</span>
              <span className="inline-flex items-center">
                <StatusGlyph status={traceEventToKind({ type: event.type })} />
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
