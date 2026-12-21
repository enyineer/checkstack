import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable sentences of the "Queue lag" problem story. Keys are
 * `queue.<name>`; `{name}` placeholders are filled from the stored params.
 */
export const queueProblemMessages = defineMessages(pluginMetadata, {
  lagHeadline: "{pending} jobs are waiting in the job queue, so background work runs late",
  lagHeadlineCritical: "The job queue is badly behind: {pending} jobs are waiting",
  lagHeadlineCaughtUp: "The job queue has caught up: {pending} jobs are waiting",
  lagSymptom: "Too many jobs waiting",
  lagItemQueue: "Job queue",
  lagContext: "Checks, syncs and automations run through it",
  factJobsWaiting: "Jobs waiting",
  factWarning: "Warning level",
  factCritical: "Critical level",
  linkSettings: "Queue settings",
  linkOpenSettings: "Open queue settings",
});
