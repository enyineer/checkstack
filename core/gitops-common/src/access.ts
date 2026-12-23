import { defineAccessRule } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the GitOps plugin.
 */
export const gitopsAccess = {
  /**
   * Provider management (add/edit/remove Git providers). NOT a default:
   * regular users don't need the GitOps page (which gates on `read`);
   * grant `provider.read` explicitly to roles that should see it.
   */
  provider: {
    read: defineAccessRule({
      plugin: pluginMetadata,
      resource: "provider", label: "GitOps provider", labelPlural: "GitOps providers",
      level: "read",
      description: "View GitOps providers and sync status",
    }),
    operate: defineAccessRule({
      plugin: pluginMetadata,
      resource: "provider", label: "GitOps provider", labelPlural: "GitOps providers",
      level: "operate",
      description: "Trigger a sync of a GitOps provider now",
    }),
    manage: defineAccessRule({
      plugin: pluginMetadata,
      resource: "provider", label: "GitOps provider", labelPlural: "GitOps providers",
      level: "manage",
      description:
        "Add, edit, and remove GitOps providers and decide what happens to orphaned objects",
    }),
  },

  /**
   * Read-only provenance lookups (is this entity GitOps-managed, and from
   * where?). Deliberately separate from `provider.read`: the provenance-lock
   * indicators in the catalog/dependency/health-check editors need
   * `getProvenance`/`listProvenance` for every editing user, while the GitOps
   * PAGE (providers, sync status) stays admin-granted.
   */
  provenance: {
    read: defineAccessRule({
      plugin: pluginMetadata,
      resource: "provenance", label: "GitOps provenance", labelPlural: "GitOps provenance",
      level: "read",
      description: "View GitOps provenance (which entities are managed from Git)",
    }),
  },

  /** Kind registry browsing. */
  kinds: {
    read: defineAccessRule({
      plugin: pluginMetadata,
      resource: "kinds", label: "GitOps kind", labelPlural: "GitOps kinds",
      level: "read",
      description: "View entity kind definitions and schemas",
    }),
  },
};
