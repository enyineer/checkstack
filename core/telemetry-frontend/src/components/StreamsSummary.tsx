import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  TelemetryApi,
  type SourceTypeDescriptor,
  type TelemetrySignal,
} from "@checkstack/telemetry-common";
import { bindingsToArray, type BindingSelection } from "../lib/binding-editor.logic";
import { NO_STREAM_TEXT, streamSentence } from "../lib/source-editor.logic";

export interface StreamsSummaryProps {
  descriptor: SourceTypeDescriptor;
  selection: BindingSelection;
  /** Names the source already knows, for a stream the caller cannot list. */
  streamNames?: Partial<Record<TelemetrySignal, string | null>>;
}

/** Where a source's data goes, in full sentences with the streams' names. */
export function StreamsSummary({ descriptor, selection, streamNames = {} }: StreamsSummaryProps) {
  if (bindingsToArray({ descriptor, selection }).length === 0) return <>{NO_STREAM_TEXT}</>;
  return (
    <span className="inline-flex flex-wrap gap-x-1">
      {descriptor.signals.map((signal) => (
        <SignalSentence
          key={signal}
          signal={signal}
          streamId={selection[signal]}
          knownName={streamNames[signal]}
        />
      ))}
    </span>
  );
}

/** Its own component, so each kind of data owns one query. */
function SignalSentence({
  signal,
  streamId,
  knownName,
}: {
  signal: TelemetrySignal;
  streamId: string | null | undefined;
  knownName?: string | null;
}) {
  const client = usePluginClient(TelemetryApi);
  const streams = client.listBindableStreams.useGatedQuery({ signal });
  const streamName =
    readyData(streams)?.streams.find((stream) => stream.id === streamId)?.name ?? knownName;
  return <span>{streamSentence({ signal, streamId, streamName })}</span>;
}
