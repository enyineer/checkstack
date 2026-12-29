import { decrypt, encrypt, isEncrypted } from "@checkstack/backend-api/host";
import type { GitOpsProviderType } from "@checkstack/gitops-backend-api";
import { secretFieldsOf } from "./provider-types";

/**
 * The provider's type-specific JSON config (plan v2, decision 3).
 *
 * A provider type may declare config fields beyond the shared columns (for
 * example a Backstage namespace/kind allow-list). Those live in the provider's
 * JSON `config` column. A field the type names in `secretFields` is encrypted
 * at rest and never returned to a caller.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The version a provider row's type-specific config is written at. */
export function currentConfigVersion({
  type,
}: {
  type: Pick<GitOpsProviderType, "config">;
}): number {
  return type.config?.version ?? 1;
}

/**
 * The stored type-specific config carried forward to the type's CURRENT
 * version. A row written before the type changed its stored shape (its
 * `config_version` is older) runs the type's migration chain; a row at the
 * current version, or a type with no `config`, passes through unchanged.
 * Secret fields are still encrypted here: a migration moves them as opaque
 * strings.
 */
export async function migrateStoredConfig({
  type,
  config,
  version,
}: {
  type: Pick<GitOpsProviderType, "config">;
  config: unknown;
  /** The row's `config_version`. */
  version: number;
}): Promise<unknown> {
  const stored = type.config;
  if (!stored || version >= stored.version) return config;
  const migrated = await stored.migrateRecord({
    version,
    data: isRecord(config) ? config : {},
  });
  return migrated.data;
}

/**
 * Merge the parsed extras and secret changes into the stored JSON config.
 * `existing` is the provider's current config; an extra field overrides it, a
 * secret field with an empty string is cleared, a non-empty one is encrypted,
 * and an absent secret field keeps its stored value.
 */
export function serializeProviderConfig({
  type,
  extra,
  secrets,
  existing,
}: {
  type: Pick<GitOpsProviderType, "configForm">;
  extra: Record<string, unknown>;
  secrets: Record<string, string>;
  existing: unknown;
}): Record<string, unknown> {
  const base = isRecord(existing) ? { ...existing } : {};
  const config: Record<string, unknown> = { ...base, ...extra };
  const secretSet = new Set(secretFieldsOf({ type }));
  for (const [key, value] of Object.entries(secrets)) {
    if (!secretSet.has(key)) continue;
    if (value === "") {
      delete config[key];
    } else {
      config[key] = encrypt(value);
    }
  }
  return config;
}

/**
 * The config with every secret that is stored in the clear encrypted, or
 * `undefined` when there is none.
 */
export function encryptClearProviderSecrets({
  type,
  config,
}: {
  type: Pick<GitOpsProviderType, "configForm">;
  config: unknown;
}): Record<string, unknown> | undefined {
  if (!isRecord(config)) return undefined;
  const encrypted: Record<string, string> = {};
  for (const key of secretFieldsOf({ type })) {
    const value = config[key];
    if (typeof value === "string" && value !== "" && !isEncrypted(value)) {
      encrypted[key] = encrypt(value);
    }
  }
  return Object.keys(encrypted).length === 0 ? undefined : { ...config, ...encrypted };
}

/** The secret fields of `config` that hold a stored value. */
export function storedSecretFields({
  type,
  config,
}: {
  type: Pick<GitOpsProviderType, "configForm">;
  config: unknown;
}): string[] {
  return isRecord(config)
    ? secretFieldsOf({ type }).filter((field) => Boolean(config[field]))
    : [];
}

/** The config as a caller may see it: secret fields are dropped, never returned. */
export function publicProviderConfig({
  type,
  config,
}: {
  type: Pick<GitOpsProviderType, "configForm">;
  config: unknown;
}): Record<string, unknown> {
  if (!isRecord(config)) return {};
  const secretSet = new Set(secretFieldsOf({ type }));
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (secretSet.has(key)) continue;
    out[key] = value;
  }
  return out;
}

/** The config with its secret fields decrypted, for a sync run. */
export function resolveProviderConfig({
  type,
  config,
}: {
  type: Pick<GitOpsProviderType, "configForm">;
  config: unknown;
}): Record<string, unknown> {
  if (!isRecord(config)) return {};
  const secretSet = new Set(secretFieldsOf({ type }));
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (secretSet.has(key)) {
      if (typeof value === "string" && !isEncrypted(value)) {
        // Still in the clear (see `clear-secret-backfill.ts`): use it as it is.
        out[key] = value;
      } else if (typeof value === "string") {
        try {
          out[key] = decrypt(value);
        } catch {
          // A config secret that cannot be decrypted is omitted; the sync fails
          // loudly if the scraper needs it.
        }
      }
      continue;
    }
    out[key] = value;
  }
  return out;
}
