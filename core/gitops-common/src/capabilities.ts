import { defineCapabilities } from "@checkstack/common";

import { gitopsAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the GitOps plugin. Providers hold repository credentials and
 * decide which objects are created or deleted from Git, so managing them is
 * admin; running a sync of an already configured provider is operate.
 */
export const gitopsCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewProvenance: {
      title: "See what is managed from Git",
      description:
        "See which objects are managed from Git (shown as a lock on their editors) and the kinds of object GitOps understands.",
      level: "view",
      rules: [gitopsAccess.provenance.read, gitopsAccess.kinds.read],
    },
    view: {
      title: "View GitOps providers",
      description:
        "See the Git providers Checkstack syncs from, their sync status and orphaned objects.",
      level: "view",
      rules: [gitopsAccess.provider.read],
      requires: ["viewProvenance"],
    },
    sync: {
      title: "Sync GitOps providers",
      description:
        "Start a sync of a configured Git provider now instead of waiting for the schedule.",
      level: "operate",
      rules: [gitopsAccess.provider.operate],
      requires: ["view"],
    },
    manage: {
      title: "Manage GitOps providers",
      description:
        "Add, change and remove Git providers, and confirm or dismiss the deletion of orphaned objects.",
      level: "admin",
      rules: [gitopsAccess.provider.manage],
      requires: ["sync"],
    },
  },
});
