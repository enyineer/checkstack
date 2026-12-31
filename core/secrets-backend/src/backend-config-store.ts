import { z } from "zod";
import { type SettingsService } from "@checkstack/backend-api";
import { configString, defineSettings, migrationChain, secret } from "@checkstack/common";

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
export const BACKEND_CONFIG_VERSION = 2;

/** The nested legacy Vault connection (never read; kept so old rows round-trip). */
const legacyVaultSchema = z.object({
  address: configString({ "x-destination": true }),
  mount: z.string().default("secret"),
  authMethod: z.enum(["token", "approle", "oidc"]),
  role: z.string().optional(),
  authMount: configString({ "x-destination": true }).optional(),
  namespace: configString({ "x-destination": true }).optional(),
  /** Encrypted at rest; stripped by getRedacted. */
  credential: secret().optional(),
});

/** The shape stored at version 1: backend ids were the bare plugin-local ids. */
interface StoredBackendConfigV1 {
  activeBackend: string;
  vault?: z.input<typeof legacyVaultSchema>;
  lastCheck?: {
    backend: string;
    ok: boolean;
    checkedAt: string;
    message?: string;
  };
}

/**
 * Backend ids before they were qualified with the contributing plugin
 * (`<pluginId>.<id>`): the two built-in backends. A version-1 row names one of
 * these; the version-2 migration rewrites it so the choice survives the
 * qualification. An id nobody contributes anymore falls back to the default
 * backend at read time, as it always did.
 */
export const LEGACY_BACKEND_IDS: Readonly<Record<string, string>> = {
  local: "secrets-backend-local.local",
  vault: "secrets-backend-vault.vault",
};

const qualifyLegacyBackendId = ({ id }: { id: string }): string =>
  LEGACY_BACKEND_IDS[id] ?? id;

/**
 * Schema for settings storage. Uses `secret()`
 * for the credential so it is encrypted at rest + redacted on safe reads.
 */
export const storedBackendConfigSchema = z.object({
  /**
   * Qualified id of the chosen backend (`secrets-backend-local.local`). Absent
   * until a choice is saved: the backend that declares `capabilities.isDefault`
   * is used.
   */
  activeBackend: z.string().optional(),
  /**
   * Legacy: an external backend's connection once lived here. It is never
   * read (each backend plugin now stores its own config); the shape stays so
   * existing rows round-trip unchanged.
   */
  vault: legacyVaultSchema.optional(),
  /**
   * Most recent `testBackend` result (status only, never a value). Optional,
   * so existing rows stay valid without a config migration.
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
 * saved means "no backend chosen yet" (the default backend), which is why the
 * store reads with `find`, not `get`.
 */
export const backendConfigSettings = defineSettings({
  id: BACKEND_CONFIG_ID,
  version: BACKEND_CONFIG_VERSION,
  schema: storedBackendConfigSchema,
  default: {},
  migrations: migrationChain<StoredBackendConfigV1>({
    examples: [
      { activeBackend: "local" },
      {
        activeBackend: "vault",
        lastCheck: {
          backend: "vault",
          ok: true,
          checkedAt: "2026-01-01T00:00:00.000Z",
        },
      },
    ],
  }).step({
    fromVersion: 1,
    toVersion: 2,
    description:
      "Qualify the stored backend ids with the contributing plugin (local -> secrets-backend-local.local, vault -> secrets-backend-vault.vault)",
    migrate: (v1) => ({
      ...v1,
      activeBackend: qualifyLegacyBackendId({ id: v1.activeBackend }),
      ...(v1.lastCheck
        ? {
            lastCheck: {
              ...v1.lastCheck,
              backend: qualifyLegacyBackendId({ id: v1.lastCheck.backend }),
            },
          }
        : {}),
    }),
  }),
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
    save: (data) => settings.set({ def: backendConfigSettings, value: data }),
  };
}
