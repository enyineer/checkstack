import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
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
  icon: "KeyRound",
  routes: { page: "home", legacy: ["/secrets"] },
  // One secret: metadata, rotation state and every place it is used. The value
  // is never shown. `:name` is the secret name (letters, digits, `_` and `-`);
  // the word in front lets a secret be called "list" or "storage".
  subRoutes: [
    {
      path: "/secret/:name",
      label: "Secret",
      key: "detail",
      legacy: ["/settings/secrets/:name"],
    },
    // Choose and set up where secret values are kept.
    {
      path: "/backend/setup",
      label: "Storage backend",
      key: "backendSetup",
      gate: { procedure: secretsContract.setBackendConfig },
    },
  ],
  keywords: [
    "secret store",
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
        "Every secret with where it is used, its owning team and its rotation state.",
      keywords: ["used by", "owner", "overdue", "due"],
      // Change-level: `secrets.read` is a default rule every signed-in user
      // holds (secret pickers still read names), so it must NOT reveal the
      // page. Global manage, or a team that may create a secret or edit one.
      gate: {
        any: [
          { procedure: secretsContract.createSecret },
          { procedure: secretsContract.updateSecretPolicy },
        ],
      },
      fields: [
        { id: "rotate-every-days", label: "Rotate every (days)" },
        { id: "owner-team", label: "Owning team" },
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
        "Where secret values are kept (the local encrypted store or an external secret store) and the last connection check.",
      keywords: ["backend", "external store", "connection"],
      gate: { procedure: secretsContract.setBackendConfig },
      fields: [
        { id: "active-backend", label: "Active backend" },
        { id: "backend-connection", label: "Connection" },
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
