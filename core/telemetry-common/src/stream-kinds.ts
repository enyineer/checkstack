import type { TelemetrySignal } from "./signal-model";

/** The words for one kind of stream. */
export interface StreamKindWords {
  /** Used inside a sentence: "log stream". */
  singular: string;
  /** Used inside a sentence: "log streams". */
  plural: string;
  /** What the stream keeps: "logs". */
  data: string;
}

/**
 * The words for the three kinds of streams, by what they keep. The stream
 * lists, the empty pages, the source editor and the create buttons all read
 * them here, so the three plugins cannot drift apart.
 */
export const STREAM_KIND_WORDS: Record<TelemetrySignal, StreamKindWords> = {
  logs: { singular: "log stream", plural: "log streams", data: "logs" },
  metrics: { singular: "metric stream", plural: "metric streams", data: "metrics" },
  traces: { singular: "trace stream", plural: "trace streams", data: "traces" },
};

/** The way from nothing to data, told the same on every empty page. */
export interface EmptyStreamsText {
  title: string;
  description: string;
  steps: readonly string[];
}

/** What a page says while there is no stream of this kind. */
export function emptyStreamsText({ signal }: { signal: TelemetrySignal }): EmptyStreamsText {
  const { singular, plural, data } = STREAM_KIND_WORDS[signal];
  return {
    title: `No ${plural} yet`,
    description: `A stream keeps the ${data} of one or more systems. Create one, then create a source that sends ${data} to it.`,
    steps: [`Create a ${singular}`, "Create a source", `See your ${data}`],
  };
}

/** Labels the stream lists and the overview tiles share. */
export const STREAM_FACT_LABELS = {
  lastReceived: "Last received",
  /** Data that was sent but did not arrive whole. */
  notReceived: "Not received",
  valuesPerMinute: "Values per minute",
  linesPerMinute: "Lines per minute",
} as const;
