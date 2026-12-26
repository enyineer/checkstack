import { z } from "zod";
import { defineForm, field } from "@checkstack/common";

/**
 * Vault authentication methods:
 * - `token`: a static Vault token (the `credential`).
 * - `approle`: AppRole `role_id` (`role`) + `secret_id` (`credential`).
 * - `oidc`: OIDC/JWT login: `role` is the Vault role, `credential` is the
 *   JWT presented to Vault's `jwt`/`oidc` auth mount.
 */
export const VAULT_AUTH_METHODS = ["token", "approle", "oidc"] as const;
export const vaultAuthMethodSchema = z.enum(VAULT_AUTH_METHODS);
export type VaultAuthMethod = z.infer<typeof vaultAuthMethodSchema>;

/** Option labels shared by the connection form and the stored config schema. */
export const VAULT_AUTH_METHOD_LABELS = {
  token: { label: "Token", description: "A static Vault token." },
  approle: {
    label: "AppRole",
    description: "A role id and a secret id.",
  },
  oidc: {
    label: "OIDC / JWT",
    description: "A JWT presented to Vault's JWT/OIDC auth.",
  },
} as const;

/**
 * The Vault connection form: what the secrets settings page renders (served
 * as JSON Schema through `getBackendConfig`), what `setBackendConfig`
 * validates and what the AI dry run checks. Stored as `StoredVaultConfig`
 * (same keys), so nothing migrates.
 */
export const vaultConfigForm = defineForm(
  z.object({
    address: field
      .text({
        label: "Vault address",
        description: "URL of the Vault server, including the port.",
        placeholder: "https://vault.example.com:8200",
        format: "url",
        section: "connection",
      })
      .max(2000),
    mount: field
      .text({
        label: "KV v2 mount",
        description:
          "Mount path of the KV version 2 secrets engine that holds the values.",
        placeholder: "secret",
        section: "connection",
      })
      .min(1)
      .max(200)
      .default("secret"),
    namespace: field
      .text({
        label: "Namespace",
        description:
          "Only for Vault Enterprise, for example admin/team-a. Leave it empty for open-source Vault.",
        section: "connection",
        advanced: true,
      })
      .max(200)
      .optional(),
    authMethod: field.enum(VAULT_AUTH_METHODS, {
      label: "Sign in with",
      labels: VAULT_AUTH_METHOD_LABELS,
      style: "segmented",
      section: "auth",
    }),
    role: field
      .text({
        label: "Role",
        description:
          "The AppRole role_id, or the Vault role that the JWT is for.",
        section: "auth",
        hiddenWhen: { authMethod: ["token"] },
      })
      .max(200)
      .optional(),
    credential: field
      .secret({
        label: "Credential",
        description:
          "The token, the AppRole secret_id or the JWT. Stored encrypted in Checkstack (never in Vault) and never shown again.",
        section: "auth",
      })
      .max(20_000)
      .optional(),
    authMount: field
      .text({
        label: "Auth mount",
        description:
          "Mount path of the auth method. Defaults to approle or jwt.",
        section: "auth",
        advanced: true,
        hiddenWhen: { authMethod: ["token"] },
      })
      .max(200)
      .optional(),
  }),
  {
    sections: [
      {
        id: "connection",
        title: "Connection",
        description:
          "Which Vault server and secrets engine Checkstack reads from.",
      },
      {
        id: "auth",
        title: "Authentication",
        description: "How Checkstack signs in to Vault.",
      },
    ],
    summary: (value) => `Reads secrets from ${value.address} (${value.mount})`,
  },
);

export type VaultConfigValues = z.infer<typeof vaultConfigForm.schema>;
