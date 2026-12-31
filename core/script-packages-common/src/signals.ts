import { createSignal } from "@checkstack/signal-common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Fired when a vulnerability-audit pass completes (scheduled or on-demand)
 * so the settings page live-refreshes its advisory list + last-run summary
 * without a manual reload.
 */
export const SCRIPT_PACKAGES_AUDIT_COMPLETED_SIGNAL = createSignal({
  plugin: pluginMetadata,
  id: "script_packages_audit_completed",
  scope: "plugin",
  // Says only that an audit finished: every signed-in browser receives it.
  payloadSchema: z.object({}),
});
