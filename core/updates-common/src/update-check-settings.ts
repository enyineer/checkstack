import { defineSettings, field } from "@checkstack/common";
import { z } from "zod";
import { updatesAccess } from "./access";

/** The update check settings: on/off, release line and admin notifications. */
export const UpdatesSettingsSchema = z.object({
  enabled: field
    .boolean({
      label: "Check for updates",
      description:
        "Ask GitHub once a day whether a newer Checkstack release is available. Turn this off to stop the check entirely.",
    })
    .default(true),
  releaseLine: field
    .enum(["stable", "rc"], {
      label: "Release line",
      description:
        "Which releases count: stable releases only, or release candidates as well.",
      labels: { stable: "Stable", rc: "Release candidates (beta)" },
      style: "segmented",
    })
    .default("stable"),
  notifyAdmins: field
    .boolean({
      label: "Notify admins",
      description:
        "Send one notification to platform admins when a newer release is available.",
    })
    .default(true),
});
export type UpdatesSettings = z.infer<typeof UpdatesSettingsSchema>;

/**
 * The update check settings. The id is the PERSISTED config id. Global-only
 * (no team grant): the settings are instance-wide.
 */
export const updatesSettings = defineSettings({
  id: "updates",
  version: 1,
  schema: UpdatesSettingsSchema,
  default: { enabled: true, releaseLine: "stable", notifyAdmins: true },
  access: updatesAccess.settings,
  names: { get: "getUpdatesSettings", update: "updateUpdatesSettings" },
  ai: {
    get: {
      title: "Get update check settings",
      description:
        "Get the update check settings: whether this instance checks GitHub for a newer Checkstack release, which release line counts (stable or release candidates), and whether admins are notified.",
    },
    update: {
      title: "Change update check settings",
      description:
        "Change the update check settings: turn the daily check on or off, choose the release line (stable or release candidates), and turn admin notifications on or off.",
    },
  },
});
