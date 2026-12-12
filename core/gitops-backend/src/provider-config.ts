import { decrypt, encrypt } from "@checkstack/backend-api";

import type { GitOpsProviderType } from "./provider-types";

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

/** The config field names a type stores encrypted (the `authToken` column is separate). */
function secretFieldsOf({ type }: { type: GitOpsProviderType }): Set<string> {
  return new Set(type.secretFields ?? ["authToken"]);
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
  type: GitOpsProviderType;
  extra: Record<string, unknown>;
  secrets: Record<string, string>;
  existing: unknown;
}): Record<string, unknown> {
  const base = isRecord(existing) ? { ...existing } : {};
  const config: Record<string, unknown> = { ...base, ...extra };
  const secretSet = secretFieldsOf({ type });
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

/** The config as a caller may see it: secret fields are dropped, never returned. */
export function publicProviderConfig({
  type,
  config,
}: {
  type: GitOpsProviderType;
  config: unknown;
}): Record<string, unknown> {
  if (!isRecord(config)) return {};
  const secretSet = secretFieldsOf({ type });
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
  type: GitOpsProviderType;
  config: unknown;
}): Record<string, unknown> {
  if (!isRecord(config)) return {};
  const secretSet = secretFieldsOf({ type });
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (secretSet.has(key)) {
      if (typeof value === "string") {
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
