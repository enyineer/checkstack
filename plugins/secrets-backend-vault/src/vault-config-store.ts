import { z } from "zod";
import { type SettingsService } from "@checkstack/backend-api";
import { configString, defineSettings, field, Versioned, secret } from "@checkstack/common";
import {
  DEFAULT_VAULT_FOLDER,
  DEFAULT_VAULT_VALUE_KEY,
  MAX_VAULT_CREDENTIAL_LENGTH,
  VAULT_AUTH_METHODS,
  VAULT_AUTH_METHOD_LABELS,
} from "./vault-config-form";

/**
 * The Vault backend's own connection config, persisted via its
 * plugin-scoped `ConfigService`. The auth `credential` is `x-secret`, so
 * ConfigService encrypts it at rest with the AES-GCM master key
 * (env-provided) and `getRedacted` strips it. This is how the Vault auth
 * secret is bootstrapped WITHOUT storing it in Vault (the chicken/egg from
 * the plan): it lives encrypted in the platform config, never in Vault,
 * never returned to a browser, never logged.
 */
export const VAULT_CONFIG_ID = "vault-config";
export const VAULT_CONFIG_VERSION = 1;

export const storedVaultConfigSchema = z.object({
  address: configString({ "x-destination": true })
    .max(2000)
    .describe("URL of the Vault server, including the port."),
  mount: z
    .string()
    .max(200)
    .default("secret")
    .describe(
      "Mount path of the KV version 2 secrets engine that holds the values.",
    ),
  authMethod: field
    .enum(VAULT_AUTH_METHODS, {
      label: "Sign in with",
      labels: VAULT_AUTH_METHOD_LABELS,
    })
    .describe("How Checkstack signs in to Vault."),
  role: z
    .string()
    .max(200)
    .optional()
    .describe("AppRole role id, or the Vault role of an OIDC / JWT login."),
  authMount: configString({ "x-destination": true })
    .max(200)
    .optional()
    .describe("Mount path of the auth method, when it is not the default."),
  namespace: configString({ "x-destination": true })
    .max(200)
    .optional()
    .describe("Vault Enterprise namespace; empty for open-source Vault."),
  folder: z
    .string()
    .max(200)
    .default(DEFAULT_VAULT_FOLDER)
    .describe("Folder in the mount that holds the secrets."),
  valueKey: z
    .string()
    .max(200)
    .default(DEFAULT_VAULT_VALUE_KEY)
    .describe("Key inside each secret that holds its value."),
  /** Encrypted at rest; stripped by getRedacted. */
  credential: secret()
    .max(MAX_VAULT_CREDENTIAL_LENGTH)
    .optional()
    .describe(
      "Token, AppRole secret id or OIDC JWT. Stored encrypted, never returned.",
    ),
});

/**
 * The stored connection config as the backend's registry `config` (the shape
 * and version this plugin persists under {@link VAULT_CONFIG_ID}).
 */
export const vaultStoredConfig = new Versioned({
  version: VAULT_CONFIG_VERSION,
  schema: storedVaultConfigSchema,
});

/**
 * The Vault connection as an INTERNAL settings store (no procedures: the
 * secrets plugin's `setBackendConfig` writes it through the backend). `default`
 * is a placeholder: a row that was never saved means "Vault is not configured",
 * which is why the store reads with `find`, not `get`.
 */
export const vaultConfigSettings = defineSettings({
  id: VAULT_CONFIG_ID,
  version: VAULT_CONFIG_VERSION,
  schema: storedVaultConfigSchema,
  default: {
    address: "",
    mount: "secret",
    authMethod: "token",
    folder: DEFAULT_VAULT_FOLDER,
    valueKey: DEFAULT_VAULT_VALUE_KEY,
  },
});

export type StoredVaultConfig = z.infer<typeof storedVaultConfigSchema>;

export interface VaultConfigStore {
  /** Full config incl. decrypted credential — service-only (resolve path). */
  load(): Promise<StoredVaultConfig | undefined>;
  /** Config without the credential — safe for the admin DTO. */
  loadRedacted(): Promise<Partial<StoredVaultConfig> | undefined>;
  save(config: StoredVaultConfig): Promise<void>;
}

export function createVaultConfigStore({
  settings,
}: {
  settings: SettingsService;
}): VaultConfigStore {
  return {
    load: async () => {
      const stored = await settings.find(vaultConfigSettings);
      return stored;
    },
    loadRedacted: () => settings.findRedacted(vaultConfigSettings),
    save: (data) => settings.set({ def: vaultConfigSettings, value: data }),
  };
}
