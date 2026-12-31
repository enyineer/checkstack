import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { StatusOrNeutral } from "@checkstack/common";
import {
  Timeline,
  TimelineDot,
  StatusGlyph,
  DateTimeText,
  Panel,
  cn,
  statusKindStyles,
} from "@checkstack/ui";

/** Dot background: a quiet surface, with the status hue carried by the icon. */
const dotClass = (status: StatusOrNeutral): string =>
  cn("bg-secondary", statusKindStyles[status].text);

export interface StreamEventVisual {
  icon: LucideIcon;
  status: StatusOrNeutral;
  /** Screen-reader label of the status glyph. */
  label: string;
}

/** The fields the timeline reads off a stream's important event. */
export interface StreamTimelineEvent {
  id: string;
  title: string;
  ts: Date;
  type: string;
}

export interface StreamImportantEventsTimelineProps<
  E extends StreamTimelineEvent,
> {
  events: E[];
  /** Icon + status + label of an event's type (per stream kind). */
  getVisual: (event: E) => StreamEventVisual;
  /** The status kind drawn as the row's trailing glyph. */
  getKind: (event: E) => StatusOrNeutral;
  /**
   * What exactly happened, under the title: the text of a new log pattern, the
   * service with the errors. Leave it out when the title says it all.
   */
  getDetail?: (event: E) => ReactNode;
  /** Empty-state copy naming this stream kind's event types. */
  emptyDescription: string;
  /** Makes rows clickable (e.g. a deep link into Explore). */
  onEventClick?: (event: E) => void;
}

/**
 * The important-events timeline shared by the log, metric and trace stream
 * overviews: a type-specific icon and status per event. Each stream plugin
 * supplies its own event-type visuals and empty-state copy.
 */
export function StreamImportantEventsTimeline<E extends StreamTimelineEvent>({
  events,
  getVisual,
  getKind,
  getDetail,
  emptyDescription,
  onEventClick,
}: StreamImportantEventsTimelineProps<E>) {
  // `Timeline` requires a `date` field; carry the event's `ts` as that field.
  const items = events.map((e) => ({ ...e, date: e.ts }));
  return (
    <Timeline
      items={items}
      sortOrder="desc"
      emptyTitle="No important events yet"
      emptyDescription={emptyDescription}
      maxHeight="max-h-[28rem]"
      renderDot={(event) => {
        const { icon: Icon, status } = getVisual(event);
        // Positioning comes from TimelineDot so this dot cannot drift off the
        // rail; only the status is decided here.
        return (
          <TimelineDot className={dotClass(status)}>
            <Icon className="size-3.5" aria-hidden />
          </TimelineDot>
        );
      }}
      renderItem={(event) => {
        const { label } = getVisual(event);
        const detail = getDetail?.(event);
        const clickable = !!onEventClick;
        return (
          <Panel
            className={cn(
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
                <StatusGlyph status={getKind(event)} />
                <span className="sr-only">{label}</span>
              </span>
            </div>
            {detail && (
              <div className="mt-0.5 line-clamp-2 break-words font-mono text-xs text-muted-foreground">
                {detail}
              </div>
            )}
            <DateTimeText
              value={event.ts}
              mode="datetime"
              className="mt-1 block text-xs text-muted-foreground tabular-nums"
            />
          </Panel>
        );
      }}
    />
  );
}
