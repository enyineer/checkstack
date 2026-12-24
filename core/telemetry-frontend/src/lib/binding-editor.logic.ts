import type {
  BindableStream,
  SourceBinding,
  SourceTypeDescriptor,
  TelemetrySignal,
  TelemetrySource,
} from "@checkstack/telemetry-common";

/**
 * Pure logic for the multi-signal binding editor. A source type emits one or
 * more signals (`descriptor.signals`); an instance sends each emitted signal
 * to at most one owning stream (or does not keep it). The editor holds a
 * per-signal selection; these helpers seed it, convert it to the contract's
 * `SourceBinding[]`, and build the per-signal picker options. Kept React-free
 * so the seeding / conversion / option rules are unit-testable.
 */

/** Per-signal stream selection: `null` (or absent) means "not kept". */
export type BindingSelection = Partial<Record<TelemetrySignal, string | null>>;

const SIGNAL_LABELS: Record<TelemetrySignal, string> = {
  logs: "Logs",
  metrics: "Metrics",
  traces: "Traces",
};

/** Human label for a signal (picker row heading). */
export function signalLabel(signal: TelemetrySignal): string {
  return SIGNAL_LABELS[signal];
}

/** Select value standing in for "do not keep this signal". */
export const NOT_KEPT_VALUE = "__telemetry_not_kept__";

/** Map a selected stream id (or null) to the Select's string value. */
export function toStreamValue(streamId: string | null | undefined): string {
  return streamId ?? NOT_KEPT_VALUE;
}

/** Map a Select value back to a stream id (or null for "do not keep"). */
export function fromStreamValue(value: string): string | null {
  return value === NOT_KEPT_VALUE ? null : value;
}

/**
 * Seed the per-signal selection. Every signal the type emits starts unbound;
 * then, for an EDIT, each stored binding pre-fills its signal, and for a CREATE
 * opened from a stream section, the embedding `{presetSignal, presetStreamId}`
 * pre-fills that one signal. Additional signals stay unbound.
 */
export function initialBindingSelection({
  descriptor,
  source,
  presetSignal,
  presetStreamId,
}: {
  descriptor: SourceTypeDescriptor;
  source?: TelemetrySource | null;
  presetSignal?: TelemetrySignal | null;
  presetStreamId?: string | null;
}): BindingSelection {
  const selection: BindingSelection = {};
  for (const signal of descriptor.signals) selection[signal] = null;

  if (source) {
    for (const binding of source.bindings) {
      if (descriptor.signals.includes(binding.signal)) {
        selection[binding.signal] = binding.streamId;
      }
    }
    return selection;
  }

  if (
    presetSignal &&
    presetStreamId &&
    descriptor.signals.includes(presetSignal)
  ) {
    selection[presetSignal] = presetStreamId;
  }
  return selection;
}

/**
 * Convert the selection to the contract's binding array, dropping unbound
 * signals and any signal the type does not emit. Order follows the type's
 * declared signal order for stability.
 */
export function bindingsToArray({
  descriptor,
  selection,
}: {
  descriptor: SourceTypeDescriptor;
  selection: BindingSelection;
}): SourceBinding[] {
  const bindings: SourceBinding[] = [];
  for (const signal of descriptor.signals) {
    const streamId = selection[signal];
    if (streamId) bindings.push({ signal, streamId });
  }
  return bindings;
}

/** Presentation of one binding in a source list. */
export interface BindingSummaryText {
  /** Always shown: the signal name. */
  primary: string;
  /** The resolved stream name, or null when it did not resolve. */
  secondary: string | null;
  /** Tooltip: where this kind of data goes, as a sentence. */
  title: string;
}

/**
 * Describe one binding for a source list. The read DTO resolves stream
 * names into `bindingStreamNames` (null when the stream was deleted or its sink
 * is not installed); when a name is present it is shown next to the signal, else
 * the list shows the signal alone and the tooltip says why.
 */
export function bindingSummaryText({
  binding,
  streamName,
}: {
  binding: SourceBinding;
  streamName?: string | null;
}): BindingSummaryText {
  const primary = signalLabel(binding.signal);
  return {
    primary,
    secondary: streamName ?? null,
    title: streamName
      ? `${primary} go to ${streamName}`
      : `${primary} go to a stream that is not available`,
  };
}

/** One option in a signal's stream picker. */
export interface StreamOption {
  value: string;
  label: string;
  /** True for the synthetic "kept but no longer listable" fallback option. */
  synthetic: boolean;
}

/**
 * Build the picker options for one signal: the streams the caller may bind
 * (resolved names), plus a synthetic option keeping a currently-selected stream
 * visible when it is no longer in the bindable list (deleted, or the caller lost
 * manage on it). The source read DTO carries a resolved `bindingStreamNames`, so
 * pass the bound stream's `selectedName` to label the synthetic option with its
 * real name; it falls back to a generic label when the name is null/absent
 * (mirrors the satellite picker's missing-option pattern).
 */
export function buildStreamOptions({
  bindable,
  selectedId,
  selectedName,
}: {
  bindable: BindableStream[];
  selectedId: string | null;
  /** Resolved display name of the selected stream, when known. */
  selectedName?: string | null;
}): StreamOption[] {
  const options: StreamOption[] = bindable.map((stream) => ({
    value: stream.id,
    label: stream.name,
    synthetic: false,
  }));
  if (selectedId && !bindable.some((stream) => stream.id === selectedId)) {
    options.push({
      value: selectedId,
      label: selectedName ?? "The current stream",
      synthetic: true,
    });
  }
  return options;
}
