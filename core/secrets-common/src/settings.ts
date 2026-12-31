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
  // One secret: its facts and every place it is used. The value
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
      label: "Where secrets are kept",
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
    "replace",
  ],
  order: 3,
  sections: [
    {
      id: "list",
      label: "Secrets",
      description:
        "Every secret with where it is used, its owning team and when it is due for a new value.",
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
        { id: "rotate-every-days", label: "Replace every (days)" },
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
      label: "Where secrets are kept",
      description:
        "Keep secret values in Checkstack or in an external store, and see whether that store works.",
      keywords: ["storage", "backend", "external store", "connection"],
      gate: { procedure: secretsContract.setBackendConfig },
      fields: [
        { id: "active-backend", label: "Where to keep secrets" },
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
