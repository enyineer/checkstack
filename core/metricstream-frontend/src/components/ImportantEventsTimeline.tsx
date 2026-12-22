import { StreamImportantEventsTimeline } from "@checkstack/telemetry-frontend";
import {
  metricEventToKind,
  type ImportantEvent,
} from "@checkstack/metricstream-common";
import { importantEventVisual } from "../lib/event-visual";

export interface ImportantEventsTimelineProps {
  events: ImportantEvent[];
}

/**
 * The viewer's important-events timeline: series-cap overflows, failing scrape
 * targets and silence/recovery.
 */
export function ImportantEventsTimeline({
  events,
}: ImportantEventsTimelineProps) {
  return (
    <StreamImportantEventsTimeline
      events={events}
      getVisual={(event) => importantEventVisual(event.type)}
      getKind={(event) => metricEventToKind({ type: event.type })}
      emptyDescription="Series-cap overflows, failing scrape targets and silence periods will appear here."
    />
  );
}
