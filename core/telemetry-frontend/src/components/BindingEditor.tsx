import { loadErrorText } from "@checkstack/common";
import {
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  Label,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { useState } from "react";
import {
  STREAM_KIND_WORDS,
  TelemetryApi,
  type SourceTypeDescriptor,
  type TelemetrySignal,
} from "@checkstack/telemetry-common";
import {
  buildStreamOptions,
  fromStreamValue,
  signalLabel,
  toStreamValue,
  type BindingSelection,
} from "../lib/binding-editor.logic";
import { CreateStreamButton } from "./CreateStreamButton";

export interface BindingEditorProps {
  descriptor: SourceTypeDescriptor;
  /** Per-signal stream selection. */
  selection: BindingSelection;
  onChange: (next: BindingSelection) => void;
  /**
   * Resolved stream names per signal from the edited source's read DTO. Used to
   * label the synthetic "kept but no longer listable" option with its real name
   * instead of a generic fallback. Absent when creating.
   */
  bindingStreamNames?: Partial<Record<TelemetrySignal, string | null>>;
  disabled?: boolean;
}

/**
 * Multi-signal binding editor: one stream picker per signal the type emits.
 * Each picker is fed by `listBindableStreams` for its signal (the streams the
 * caller may manage) and offers "Do not keep", so a signal can be left
 * out as long as one remains bound overall (the editor blocks the save
 * until one is). A currently-selected stream that is no longer listable is
 * kept visible as a synthetic option. The editor's Streams section carries the
 * heading.
 */
export function BindingEditor({
  descriptor,
  selection,
  onChange,
  bindingStreamNames,
  disabled,
}: BindingEditorProps) {
  return (
    <div className="space-y-3">
      {descriptor.signals.map((signal) => (
        <SignalBindingRow
          key={signal}
          signal={signal}
          selectedId={selection[signal] ?? null}
          selectedName={bindingStreamNames?.[signal] ?? null}
          onSelect={(streamId) =>
            onChange({ ...selection, [signal]: streamId })
          }
          disabled={disabled}
        />
      ))}
    </div>
  );
}

/**
 * One signal's stream picker. Isolated as its own component so each signal owns
 * a stable `listBindableStreams` query (React hook rules) regardless of how many
 * signals the type emits.
 */
function SignalBindingRow({
  signal,
  selectedId,
  selectedName,
  onSelect,
  disabled,
}: {
  signal: TelemetrySignal;
  selectedId: string | null;
  /** Resolved name of the selected stream, to label a synthetic option. */
  selectedName?: string | null;
  onSelect: (streamId: string | null) => void;
  disabled?: boolean;
}) {
  const client = usePluginClient(TelemetryApi);
  const streams = client.listBindableStreams.useGatedQuery({ signal });
  const [created, setCreated] = useState<{ id: string; name: string }>();
  const isLoading = streams.state === "loading";
  const failed = streams.state === "error";

  // Picker options: a neutral fallback while not ready; the empty hint below
  // only ever reads a READY result.
  const bindable = readyData(streams)?.streams ?? [];
  const options = buildStreamOptions({
    bindable,
    selectedId,
    selectedName: created?.id === selectedId ? created?.name : selectedName,
  });
  // A signal has nowhere to route when the picker resolved to no streams AND
  // nothing is already selected (no sink, or the caller manages none).
  const empty = streams.state === "ready" && options.length === 0;
  const selectId = `binding-${signal}`;

  return (
    <div className="space-y-1.5">
      <Label htmlFor={selectId}>{signalLabel(signal)}</Label>
      <Select
        value={toStreamValue(selectedId)}
        onValueChange={(value) => onSelect(fromStreamValue(value))}
        disabled={disabled || isLoading || empty}
      >
        <SelectTrigger id={selectId}>
          <SelectValue
            placeholder={
              isLoading
                ? "Loading streams..."
                : failed
                  ? loadErrorText({ thing: "the streams" })
                  : empty
                  ? "No stream to pick"
                  : "Do not keep"
            }
          />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={toStreamValue(null)}>Do not keep</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {streams.state === "error" && (
        <QueryErrorState
          compact
          error={streams.error}
          resource="streams"
          onRetry={() => void streams.refetch()}
        />
      )}
      {empty && (
        <p className="text-xs text-muted-foreground">
          There is no {STREAM_KIND_WORDS[signal].singular} you can use yet.
        </p>
      )}
      <CreateStreamButton
        signal={signal}
        variant="secondary"
        size="sm"
        onCreated={(stream) => {
          setCreated(stream);
          onSelect(stream.id);
          // The stream belongs to another plugin, so the list does not refresh by itself.
          void streams.refetch();
        }}
      />
    </div>
  );
}
