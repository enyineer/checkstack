import {
  Timeline,
  TimelineDot,
  StatusBadge,
  formatDateTime,
  type StatusTone,
} from "@checkstack/ui";
import {
  traceEventToKind,
  type ImportantEvent,
} from "@checkstack/tracestream-common";
import { importantEventVisual } from "../lib/event-visual";

/** Tinted dot background per tone, mirroring `StatusBadge`'s chip tints. */
const dotToneClass: Record<StatusTone, string> = {
  ok: "bg-success/15 text-success",
  warn: "bg-warning/15 text-warning",
  error: "bg-destructive/15 text-destructive",
  info: "bg-info/15 text-info",
  neutral: "bg-secondary text-secondary-foreground",
};

export interface ImportantEventsTimelineProps {
  events: ImportantEvent[];
}

/** `Timeline` requires a `date` field; carry the event's `ts` as that field. */
type TimelineEvent = ImportantEvent & { date: Date };

/**
 * The viewer's important-events timeline: silence/recovery, rate limiting and
 * span/service/operation-cap overflows, each with a type-specific icon and tone.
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
        const { icon: Icon, tone } = importantEventVisual(event.type);
        // Positioning comes from TimelineDot so this dot cannot drift off the
        // rail; only the tone is decided here.
        return (
          <TimelineDot className={dotToneClass[tone]}>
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
              <StatusBadge
                status={traceEventToKind({ type: event.type })}
                label={label}
              />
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
