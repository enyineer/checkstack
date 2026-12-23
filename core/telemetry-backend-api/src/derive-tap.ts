import { pluginMetadata } from "@checkstack/telemetry-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type {
  TelemetryRecord,
  TelemetrySignal,
} from "@checkstack/telemetry-common";

// =============================================================================
// DERIVE TAP (sink-owning plugins hand their post-flush batches to the
// platform's derive dispatcher)
// =============================================================================

/**
 * Dispatch one post-flush batch of a signal's normalized records to the
 * enabled derive sources configured on that input stream. Pod-local and
 * best-effort by contract: the caller invokes it AFTER its own flush
 * committed, MUST NOT await it on the ingest hot path (detach with a caught
 * promise - error isolation happens inside the dispatcher), and a dispatch
 * failure only ever surfaces on the derive INSTANCE (`lastError`), not on
 * the input stream.
 *
 * `records` may be the array itself or a LAZY thunk producing it. Pass a
 * thunk whenever building the normalized records costs real work (e.g.
 * mapping a flush's row shape back to `NormalizedLogRecord`s): the
 * dispatcher materializes it ONLY when at least one enabled derive instance
 * matches the batch's stream, so streams without derive sources pay nothing.
 */
export type TelemetryDeriveDispatch = (input: {
  streamId: string;
  records:
    | readonly TelemetryRecord<TelemetrySignal>[]
    | (() => readonly TelemetryRecord<TelemetrySignal>[]);
}) => Promise<void>;

/**
 * Extension point a SINK-OWNING plugin uses to connect its post-flush record
 * tap to the platform's derive dispatcher. Registration is buffered, so the
 * owner calls `connectTap` in `register()`/`init()` regardless of load order;
 * the platform invokes `onReady` with the dispatch function once the derive
 * dispatcher exists. A plugin that never connects a tap simply has no derive
 * sources over its signal - the seam is opt-in per signal.
 */
export interface TelemetryDeriveTapExtensionPoint {
  /**
   * Connect a tap. Returns the DISCONNECT function: after it runs, the
   * dispatch handed to `onReady` becomes a no-op (and a tap still buffered
   * before the dispatcher existed never fires). The platform also disconnects
   * every tap of a plugin when that plugin is uninstalled.
   */
  register(input: {
    /** The signal whose flushed batches the caller will dispatch. */
    signal: TelemetrySignal;
    onReady(dispatch: TelemetryDeriveDispatch): void;
  }): () => void;
}

/**
 * Connect a signal's post-flush record tap to the platform's derive
 * dispatcher so derive sources can read it.
 */
export const telemetryDeriveTapExtensionPoint =
  createExtensionPoint<TelemetryDeriveTapExtensionPoint>({
    plugin: pluginMetadata,
    id: "deriveTap",
    contributions: { register: "call" },
    description: "Connect a signal's post-flush record tap to the platform's derive dispatcher so derive sources can read it.",
    since: "1.0.0",
  });
