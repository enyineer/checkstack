import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import type { PushObservation } from "./observation";

/**
 * The push transport client: a push check never connects anywhere, so its
 * "client" hands the collector the ONE observation a received ping produced.
 */
export type PushTransportClient = TransportClient<
  Record<string, never>,
  PushObservation
>;

/** The push strategy plugin, typed by its transport client. */
export const pushTransportPlugin = defineTransportPlugin<PushTransportClient>({
  pluginMetadata,
});
