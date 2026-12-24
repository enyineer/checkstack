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
      title: "See what is managed in Git",
      description:
        "See what is managed in Git (its editor is locked and names the file), and read the GitOps file reference.",
      level: "view",
      rules: [gitopsAccess.provenance.read, gitopsAccess.kinds.read],
    },
    view: {
      title: "View GitOps providers",
      description:
        "See the Git providers Checkstack syncs from, their sync status, and what is no longer in Git.",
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
        "Add, change and remove Git providers, and decide whether an item whose file is gone is kept or deleted.",
      level: "admin",
      rules: [gitopsAccess.provider.manage],
      requires: ["sync"],
    },
  },
});
