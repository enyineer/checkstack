import { defineCapabilities } from "@checkstack/common";
import { problemsAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Problems capabilities.
 *
 * Reading problems has no capability on purpose: who may read a problem is
 * decided by its kind's gate. The instance-wide retention setting is an
 * `admin` capability like the other platform retention settings; assigning a
 * responder is an `operate` capability (the Responder level).
 */
export const problemsCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    settings: {
      title: "Manage problem settings",
      description: "Change how long closed problems are kept.",
      level: "admin",
      rules: [problemsAccess.settings],
    },
    assignResponders: {
      title: "Assign problem responders",
      description: "Set or clear the person who is handling a problem.",
      level: "operate",
      rules: [problemsAccess.responder],
    },
  },
});
