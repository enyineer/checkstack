import { z } from "zod";
import { createSignal } from "@checkstack/signal-common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Signal broadcast when queue lag status changes.
 * Frontend listens to update lag warning UI in real-time.
 */
export const QUEUE_LAG_CHANGED = createSignal({
  plugin: pluginMetadata,
  id: "lag.changed",
  scope: "plugin",
  // Says only that the lag changed: every signed-in browser receives it.
  payloadSchema: z.object({}),
});
