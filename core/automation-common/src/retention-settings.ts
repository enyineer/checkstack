import { z } from "zod";
import { defineSettings, field } from "@checkstack/common";
import { automationSettingsAccess } from "./access";

/** Default retention of finished automation runs, in days. */
export const DEFAULT_RUN_RETENTION_DAYS = 90;

/**
 * How long FINISHED automation runs (and their steps and artifacts, which are
 * deleted with the run) are kept. Runs that are still pending, running or
 * waiting are never deleted, and the newest artifact each action produced per
 * context key is always kept so a later run for the same entity can still read
 * it. `id` is the PERSISTED config id (`plugin_configs` row `automation` /
 * `automation.retention`).
 */
export const RunRetentionSettingsSchema = z.object({
  enabled: field
    .boolean({
      label: "Delete finished runs automatically",
      description: "Turn off to keep every run and its results.",
    })
    .default(true),
  retentionDays: field
    .number({
      label: "Keep runs for",
      description: "Finished runs and their results older than this are deleted.",
      unit: "days",
      integer: true,
      min: 1,
      max: 3650,
    })
    .default(DEFAULT_RUN_RETENTION_DAYS),
});

export const runRetentionSettings = defineSettings({
  id: "automation.retention",
  version: 1,
  schema: RunRetentionSettingsSchema,
  default: { enabled: true, retentionDays: DEFAULT_RUN_RETENTION_DAYS },
  access: automationSettingsAccess,
  names: { get: "getRunRetentionSettings", update: "setRunRetentionSettings" },
  ai: {
    get: {
      title: "Get automation run retention",
      description:
        "Get how long finished automation runs and their results are kept before cleanup.",
    },
    update: {
      title: "Update automation run retention",
      effect: "destructive",
      description:
        "Change automation run retention: whether finished runs (and their steps and artifacts) are deleted and after how many days. Waiting or running runs are never deleted. Only the fields you pass change.",
    },
  },
});
