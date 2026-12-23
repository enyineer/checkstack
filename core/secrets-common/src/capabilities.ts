import { defineCapabilities } from "@checkstack/common";

import { secretsAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the Secrets platform. Secret VALUES are never readable
 * through any capability: `manage` creates, rotates and deletes them, and
 * `useInConfiguration` lets a person reference one by name in a configuration.
 */
export const secretsCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewNames: {
      title: "View secret names",
      description:
        "See the names, owners and rotation state of secrets, never their values.",
      level: "view",
      rules: [secretsAccess.secret.read],
    },
    useInConfiguration: {
      title: "Use secrets in configuration",
      description:
        "Reference an existing secret by name in a health check or automation you build, without being able to see or change it.",
      level: "edit",
      rules: [secretsAccess.reference],
      requires: ["viewNames"],
    },
    manage: {
      title: "Manage secrets",
      description:
        "Create, rotate and delete secrets and choose where their values are stored.",
      level: "admin",
      rules: [secretsAccess.secret.manage],
      requires: ["viewNames", "useInConfiguration"],
    },
  },
});
