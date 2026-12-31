import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable sentences of the "Queue lag" problem story. Keys are
 * `queue.<name>`; `{name}` placeholders are filled from the stored params.
 */
export const queueProblemMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    lagHeadline: "Jobs are piling up in the job queue ({waiting} waiting), so background work runs late",
    lagHeadlineCritical: "The job queue is badly behind ({waiting} waiting)",
    lagHeadlineCaughtUp: "The job queue has caught up ({waiting} waiting)",
    lagSymptom: "Too many jobs waiting",
    lagSymptomCaughtUp: "The waiting jobs were worked off",
    lagItemQueue: "Job queue",
    lagContext: "Checks, syncs and automations run through it",
    factJobsWaiting: "Jobs waiting",
    factWarning: "Warning level",
    factCritical: "Critical level",
    linkSettings: "Queue settings",
    linkOpenSettings: "Open queue settings",
  },
});
