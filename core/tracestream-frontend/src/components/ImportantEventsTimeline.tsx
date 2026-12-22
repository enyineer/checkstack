import { StreamImportantEventsTimeline } from "@checkstack/telemetry-frontend";
import {
  traceEventToKind,
  type ImportantEvent,
} from "@checkstack/tracestream-common";
import { importantEventVisual } from "../lib/event-visual";

export interface ImportantEventsTimelineProps {
  events: ImportantEvent[];
}

/**
 * The viewer's important-events timeline: silence/recovery, rate limiting and
 * span/service/operation-cap overflows.
 */
export function ImportantEventsTimeline({
  events,
}: ImportantEventsTimelineProps) {
  return (
    <StreamImportantEventsTimeline
      events={events}
      getVisual={(event) => importantEventVisual(event.type)}
      getKind={(event) => traceEventToKind({ type: event.type })}
      emptyDescription="Silence periods, rate limiting and span/service/operation-cap overflows will appear here."
    />
  );
}
