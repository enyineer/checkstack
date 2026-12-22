import { StreamImportantEventsTimeline } from "@checkstack/telemetry-frontend";
import {
  logEventToKind,
  type ImportantEvent,
} from "@checkstack/logstream-common";
import { importantEventVisual } from "../lib/severity-tone";

export interface ImportantEventsTimelineProps {
  events: ImportantEvent[];
  /** Clicking an event deep-links into Explore, pre-filtered to its pattern. */
  onEventClick?: (event: ImportantEvent) => void;
}

/**
 * The viewer's important-events timeline: new patterns, error spikes, silence
 * and recoveries. Clicking an event jumps to the explorer pre-filtered to the
 * event's pattern and time.
 */
export function ImportantEventsTimeline({
  events,
  onEventClick,
}: ImportantEventsTimelineProps) {
  return (
    <StreamImportantEventsTimeline
      events={events}
      getVisual={(event) => importantEventVisual(event.type)}
      getKind={(event) => logEventToKind({ type: event.type })}
      emptyDescription="New patterns, error spikes and silence periods will appear here."
      onEventClick={onEventClick}
    />
  );
}
