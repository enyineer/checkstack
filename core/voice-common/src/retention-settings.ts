import { z } from "zod";
import { defineSettings, field } from "@checkstack/common";
import { voiceProviderManageRule } from "./access";

/** Default retention of finished call records, in days. */
export const DEFAULT_CALL_RETENTION_DAYS = 90;

/**
 * How long FINISHED phone calls (number, keys pressed, timeline) are kept.
 * Calls that have not ended are never deleted. `id` is the PERSISTED config id
 * (`plugin_configs` row `voice` / `voice.call-retention`).
 */
export const CallRetentionSettingsSchema = z.object({
  retentionDays: field
    .duration({
      label: "Keep finished calls for",
      storedAs: "d",
      integer: true,
      presets: ["30d", "90d", "180d", "365d"],
      min: "7d",
      max: "3650d",
    })
    .default(DEFAULT_CALL_RETENTION_DAYS),
});

export const callRetentionSettings = defineSettings({
  id: "voice.call-retention",
  version: 1,
  schema: CallRetentionSettingsSchema,
  default: { retentionDays: DEFAULT_CALL_RETENTION_DAYS },
  access: voiceProviderManageRule,
  names: {
    get: "getCallRetentionSettings",
    update: "setCallRetentionSettings",
  },
  ai: {
    get: {
      title: "Get call history retention",
      description:
        "Get how many days finished phone calls (number, keys pressed, timeline) are kept before they are deleted.",
    },
    update: {
      title: "Update call history retention",
      effect: "destructive",
      description:
        "Change how many days finished phone calls are kept (7 to 3650). Calls that have not ended are never deleted.",
    },
  },
});
