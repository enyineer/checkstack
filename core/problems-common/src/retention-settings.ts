import { z } from "zod";
import { defineSettings, field } from "@checkstack/common";
import { problemsSettingsAccess } from "./access";

/** Default retention of closed problems, in days. */
export const DEFAULT_PROBLEM_RETENTION_DAYS = 180;

/**
 * How long CLOSED problems (with their timeline and links) are kept. Open,
 * recovering and flapping problems are never deleted. `id` is the PERSISTED
 * config id (`plugin_configs` row `problems` / `problems.retention`).
 */
export const ProblemRetentionSettingsSchema = z.object({
  // The page and section already say what is deleted; the field only names
  // the setting. Stored in days, edited as a duration with presets.
  retentionDays: field.duration({
    label: "Keep closed problems for",
    storedAs: "d",
    integer: true,
    presets: ["30d", "90d", "180d", "365d"],
    min: "7d",
    max: "3650d",
  }).default(DEFAULT_PROBLEM_RETENTION_DAYS),
});

export const problemRetentionSettings = defineSettings({
  id: "problems.retention",
  version: 1,
  schema: ProblemRetentionSettingsSchema,
  default: { retentionDays: DEFAULT_PROBLEM_RETENTION_DAYS },
  access: problemsSettingsAccess,
  names: { get: "getRetentionSettings", update: "setRetentionSettings" },
  ai: {
    get: {
      title: "Get problem retention",
      description:
        "Get how many days closed problems (with their timeline and links) are kept before they are deleted.",
    },
    update: {
      title: "Update problem retention",
      effect: "destructive",
      description:
        "Change how many days closed problems are kept (7 to 3650). Open, recovering and flapping problems are never deleted.",
    },
  },
});
