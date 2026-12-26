import { createSignal } from "@checkstack/signal-common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Broadcast when the set of triage issues may have changed (a source reported
 * a change, or someone acknowledged / un-acknowledged a system). Debounced on
 * the emitting pod so a burst of check runs produces one signal. Frontends
 * re-read `getIssues` / `getIssueCount` on it.
 */
export const TRIAGE_ISSUES_CHANGED = createSignal({
  plugin: pluginMetadata,
  id: "triage_issues_changed",
  scope: "plugin",
  payloadSchema: z.object({
    /** Affected systems, when known. Absent means "anything may have changed". */
    systemIds: z.array(z.string()).optional(),
  }),
});
