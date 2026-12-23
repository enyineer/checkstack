import { createClientDefinition, proc } from "@checkstack/common";
import { updatesAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { UpdateCheckResultSchema, UpdatesStatusSchema, UpgradeSummarySchema } from "./schemas";
import { updatesSettings } from "./update-check-settings";

/**
 * The updates contract. `getStatus` is open to every signed-in user (the About
 * page shows an "update available" line). `checkNow` runs the check
 * immediately and is platform-admin only (`updates.settings.manage`, never
 * team-scoped). The get/update procedures of the update-check settings come
 * from `defineSettings`.
 */
export const updatesContract = {
  getStatus: proc({
    ai: {
      title: "Get update status",
      effect: "read",
      description:
        "Get the update check status: the running Checkstack version, the release line in use (stable or release candidates), whether the daily update check is on and whether the environment forces it, and the last check result (when it ran, the newest release on the line, whether an update is available and a link to the release notes).",
    },
    userType: "user",
    access: [],
  }).output(UpdatesStatusSchema),

  checkNow: proc({
    docs: {
      summary: "Check GitHub now for a newer Checkstack release",
      sideEffects: [
        "Calls GitHub for the releases of enyineer/checkstack, stores the result and, when a newer release is available and admin notifications are on, sends one notification to platform admins.",
      ],
      notes: [
        "Does nothing (and reports it) when the environment forces the check off with CHECKSTACK_UPDATE_CHECK=off.",
        "A version is notified at most once, however often the check runs.",
      ],
      idempotent: true,
    },
    userType: "user",
    access: [updatesAccess.settings],
    instanceAccess: { by: "global" },
    ai: {
      title: "Check for updates",
      effect: "mutate",
      description:
        "Run the Checkstack update check immediately: ask GitHub for the newest release on the chosen line and return the result. Use it after changing the release line, or to refresh the status on the Updates settings page.",
    },
  }).output(UpdateCheckResultSchema),

  getUpgradeSummary: proc({
    ai: {
      title: "Get upgrade summary",
      effect: "read",
      description:
        "Get what the last Checkstack upgrade changed for this instance: the releases it moved between and the entries that apply here. Data is migrated automatically; an entry of kind action names the one thing a person has to change, usually in another system.",
    },
    userType: "user",
    access: [updatesAccess.settings],
    instanceAccess: { by: "global" },
  }).output(UpgradeSummarySchema),

  // The update-check get/update procedures.
  ...updatesSettings.procedures,
};

/**
 * Client definition for type-safe `forPlugin` usage:
 * `const client = rpcApi.forPlugin(UpdatesApi);`
 */
export const UpdatesApi = createClientDefinition({ plugin: pluginMetadata, contract: updatesContract });
