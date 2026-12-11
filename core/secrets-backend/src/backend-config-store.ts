import { z } from "zod";
import { type SettingsService, secret } from "@checkstack/backend-api";
import { defineSettings } from "@checkstack/common";

/**
 * Persisted backend configuration, stored via the platform settings service
 * (a single config row keyed by {@link BACKEND_CONFIG_ID}). The Vault auth
 * `credential` is marked `x-secret`, so ConfigService encrypts it at rest
 * with the AES-GCM master key (env-provided) and `getRedacted` strips it —
 * this is how we bootstrap the Vault auth secret WITHOUT putting it in
 * Vault (the chicken/egg in the plan). The credential is never returned to
 * a browser and never logged.
 */
export const BACKEND_CONFIG_ID = "backend-config";
export const BACKEND_CONFIG_VERSION = 1;

/**
 * Schema for settings storage. Uses `secret()`
 * for the credential so it is encrypted at rest + redacted on safe reads.
 */
export const storedBackendConfigSchema = z.object({
  activeBackend: z.string().default("local"),
  /**
   * Legacy: an external backend's connection once lived here. It is never
   * read (each backend plugin now stores its own config); the shape stays so
   * existing rows round-trip unchanged.
   */
  vault: z
    .object({
      address: z.string(),
      mount: z.string().default("secret"),
      authMethod: z.enum(["token", "approle", "oidc"]),
      role: z.string().optional(),
      authMount: z.string().optional(),
      namespace: z.string().optional(),
      /** Encrypted at rest; stripped by getRedacted. */
      credential: secret().optional(),
    })
    .optional(),
  /**
   * Most recent `testBackend` result (status only, never a value). Optional,
   * so existing v1 rows stay valid without a config migration.
   */
  lastCheck: z
    .object({
      backend: z.string(),
      ok: z.boolean(),
      /** ISO timestamp. */
      checkedAt: z.string(),
      message: z.string().optional(),
    })
    .optional(),
});

/**
 * The stored backend config as an INTERNAL settings store (no procedures: the
 * secrets plugin serves `getBackendConfig` / `setBackendConfig` itself, since
 * a write also validates and tests the chosen backend). A row that was never
 * saved means "no backend chosen yet" (the local backend), which is why the
 * store reads with `find`, not `get`.
 */
export const backendConfigSettings = defineSettings({
  id: BACKEND_CONFIG_ID,
  version: BACKEND_CONFIG_VERSION,
  schema: storedBackendConfigSchema,
  default: { activeBackend: "local" },
});

export type StoredBackendConfig = z.infer<typeof storedBackendConfigSchema>;

/**
 * Thin store over the settings service for the backend config. `load` decrypts the
 * credential (service-only, for resolving against Vault); `loadRedacted`
 * omits it (safe for the frontend DTO).
 */
export interface BackendConfigStore {
  load(): Promise<StoredBackendConfig | undefined>;
  loadRedacted(): Promise<Partial<StoredBackendConfig> | undefined>;
  save(config: StoredBackendConfig): Promise<void>;
}

export function createBackendConfigStore({
  settings,
}: {
  settings: SettingsService;
}): BackendConfigStore {
  return {
    load: async () => {
      const stored = await settings.find(backendConfigSettings);
      return stored;
    },
    loadRedacted: () => settings.findRedacted(backendConfigSettings),
    save: (data) => settings.set(backendConfigSettings, data),
  };
}
