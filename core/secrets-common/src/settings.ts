import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { secretsAccess, secretsResourceTypes } from "./access";
import { secretsContract } from "./rpc-contract";

/**
 * Settings > Organization > Secrets (`/settings/secrets`). One definition
 * shared by the settings UI, the command palette and `command.findSettings`.
 */
export const secretsSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "secrets",
  group: "organization",
  label: "Secrets",
  description:
    "One list for health checks, automations, integrations and GitOps providers.",
  iconName: "KeyRound",
  keywords: [
    "vault",
    "credentials",
    "token",
    "password",
    "api key",
    "rotate",
    "rotation",
  ],
  order: 3,
  sections: [
    {
      id: "list",
      label: "Secrets",
      description:
        "Every secret with where it is used, its owner team and its rotation state.",
      keywords: ["used by", "owner", "overdue", "due"],
      // Change-level: `secrets.read` is a default rule every signed-in user
      // holds (secret pickers still read names), so it must NOT reveal the
      // page. Global manage, or an owner/editor/creator team grant.
      gate: {
        accessRule: secretsAccess.secret.manage,
        manageCapability: { objectType: secretsResourceTypes.secret },
      },
      fields: [
        { id: "rotate-every-days", label: "Rotate every (days)" },
        { id: "owner-team", label: "Owner team" },
      ],
      aiTools: [
        "secrets.listSecrets",
        "secrets.getSecretUsage",
        "secrets.createSecret",
        "secrets.setSecret",
        "secrets.updateSecretPolicy",
        "secrets.markSecretRotated",
        "secrets.deleteSecret",
      ],
    },
    {
      id: "storage",
      label: "Storage",
      description:
        "Where secret values are kept (local encrypted store or HashiCorp Vault) and the last connection check.",
      keywords: ["backend", "hashicorp", "connection"],
      gate: { procedure: secretsContract.setBackendConfig },
      fields: [
        { id: "active-backend", label: "Active backend" },
        { id: "vault-address", label: "Vault address" },
      ],
      aiTools: [
        "secrets.getBackendConfig",
        "secrets.setBackendConfig",
        "secrets.testBackend",
      ],
      order: 1,
    },
  ],
});
