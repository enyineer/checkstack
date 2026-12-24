import type { Gate } from "@checkstack/common";
import { createSlot } from "@checkstack/frontend-api";
import { pluginMetadata } from "./plugin-metadata";
import type { TelemetrySignal } from "./signal-model";

/** What the page that opens a {@link CreateStreamSlot} dialog hands it. */
export interface CreateStreamSlotContext {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stream was created. The dialog closes itself and does not leave the page. */
  onCreated: (stream: { id: string; name: string }) => void;
}

/** Which streams a {@link CreateStreamSlot} filler creates. */
export interface CreateStreamSlotMetadata {
  signal: TelemetrySignal;
  /** Who may create one: `{ procedure }` of the plugin's `createStream`. */
  gate: Gate;
}

/**
 * The "New log stream" dialog, for a page that needs a stream but does not own
 * one (the source editor). Each stream plugin contributes its own dialog, so
 * telemetry never imports a stream plugin.
 *
 * @example
 * ext.slot(CreateStreamSlot, {
 *   id: "create-stream",
 *   metadata: { signal: "logs", gate: { procedure: logstreamContract.createStream } },
 *   load: () => import("./components/CreateStreamDialog").then((m) => ({ default: m.CreateStreamDialog })),
 * })
 */
export const CreateStreamSlot = createSlot<
  CreateStreamSlotContext,
  CreateStreamSlotMetadata
>({ plugin: pluginMetadata, id: "create-stream" });
