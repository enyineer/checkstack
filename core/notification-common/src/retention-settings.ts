import { z } from "zod";
import { defineSettings, field } from "@checkstack/common";
import { notificationAccess } from "./access";

/**
 * How long notifications are kept before cleanup. The stored shape, the get and
 * update procedures and their AI descriptions come from this one declaration;
 * the settings form renders from `schema`. `id` is the PERSISTED config id
 * (`plugin_configs` row `notification` / `notification.retention`).
 */
export const RetentionSettingsSchema = z.object({
  enabled: field
    .boolean({
      label: "Delete old notifications automatically",
      description: "While this is off, every notification is kept.",
    })
    .default(false),
  retentionDays: field
    .number({
      label: "Keep notifications for",
      description: "Notifications older than this are deleted.",
      hiddenWhen: { enabled: ["false"] },
      unit: "days",
      min: 1,
      max: 365,
    })
    .default(30),
});

export const retentionSettings = defineSettings({
  id: "notification.retention",
  version: 1,
  schema: RetentionSettingsSchema,
  default: { enabled: false, retentionDays: 30 },
  access: notificationAccess.admin,
  names: { get: "getRetentionSettings", update: "setRetentionSettings" },
  ai: {
    get: {
      title: "Get notification retention",
      description:
        "Get how long notifications are retained before cleanup.",
    },
    update: {
      title: "Update notification retention",
      effect: "destructive",
      description:
        "Change the notification retention settings (whether old notifications are cleaned up and after how many days). Only the fields you pass change.",
    },
  },
});
