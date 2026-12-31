import { StreamImportantEventsTimeline } from "@checkstack/telemetry-frontend";
import {
  logEventToKind,
  patternTextOf,
  type ImportantEvent,
} from "@checkstack/logstream-common";
import { PatternTemplate } from "./PatternTemplate";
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
      // "New error pattern" alone does not say which one.
      getDetail={(event) => {
        const text = patternTextOf({ event });
        return text === undefined ? undefined : <PatternTemplate template={text} />;
      }}
      emptyDescription="You see here when a new error appears, when errors jump, and when no logs arrive."
      onEventClick={onEventClick}
    />
  );
}
