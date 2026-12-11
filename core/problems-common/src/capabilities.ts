import { defineCapabilities } from "@checkstack/common";
import { problemsAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Problems capabilities.
 *
 * Reading problems has no capability on purpose: who may read a problem is
 * decided by its kind's gate. Only the instance-wide retention setting is a
 * capability, and it is `admin` like the other platform retention settings.
 */
export const problemsCapabilities = defineCapabilities(pluginMetadata, {
  settings: {
    title: "Manage problem settings",
    description: "Change how long closed problems are kept.",
    level: "admin",
    rules: [problemsAccess.settings],
  },
});
