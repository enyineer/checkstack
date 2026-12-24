import { defineSettings } from "@checkstack/common";
import { navigationAccess } from "./access";
import {
  DEFAULT_FINDABILITY_SETTINGS,
  FindabilitySettingsSchema,
} from "./findability";

/**
 * The findability telemetry settings: stored shape, get / update procedures
 * and their AI descriptions in one declaration. `id` is the PERSISTED config
 * id; the procedure names are part of the public API.
 */
export const findabilitySettings = defineSettings({
  id: "findability-settings",
  version: 1,
  schema: FindabilitySettingsSchema,
  default: DEFAULT_FINDABILITY_SETTINGS,
  access: navigationAccess.findability,
  names: { get: "getFindabilitySettings", update: "setFindabilitySettings" },
  ai: {
    get: {
      title: "Get search and navigation statistics settings",
      description:
        "Get the settings of the search and navigation statistics: whether the app collects aggregate navigation counters (off by default), whether normalized search terms are kept, and the retention in days.",
    },
    update: {
      title: "Update search and navigation statistics settings",
      description:
        "Turn the search and navigation statistics (counts of searches, dead ends and time to reach pages, kept in this Checkstack only) on or off, choose whether normalized search terms are kept, and set the retention in days. Only the fields you pass change.",
    },
  },
});
