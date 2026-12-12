import type { SecretResolverService } from "@checkstack/backend-api";
import {
  collectSecretNames,
  normalizeSecretEnvValue,
} from "@checkstack/secrets-common";
import {
  resolveSecretsBySchema,
  type SecretStore,
} from "./secret-resolver";
import { createMaskingContext } from "./masking-context";

export type { SecretResolverService } from "@checkstack/backend-api";

/**
 * Build the resolver service over a {@link SecretStore} (typically backed
 * by the active backend's `get`).
 */
export function createSecretResolverService({
  secretStore,
}: {
  secretStore: SecretStore;
}): SecretResolverService {
  return {
    resolveSecret({ name }) {
      return secretStore.resolve(name);
    },

    resolveBySchema({ value, schema }) {
      return resolveSecretsBySchema({ value, schema, secretStore });
    },

    async resolveForRun({ secretEnv }) {
      // Normalize tolerated bare secret names to the canonical template
      // (the value schema no longer transforms — see `secretEnvValueSchema`),
      // so collection + substitution below see only `${{ secrets.NAME }}`.
      const normalized: Record<string, string> = {};
      for (const [envName, value] of Object.entries(secretEnv)) {
        normalized[envName] = normalizeSecretEnvValue(value);
      }

      // Collect every distinct secret name referenced by the mapping, so
      // we resolve each once even if reused across multiple env vars.
      const names = new Set(
        collectSecretNames({ value: Object.values(normalized) }),
      );

      // Resolve the whole batch in one shot. `resolveMany` (active-backend
      // store) resolves the active backend id ONCE for every name instead
      // of the per-name config read the old `resolve` loop incurred. Stores
      // without a batch path (e.g. a plain `resolve`-only literal) fall back
      // to looping `resolve` — same result, no batch optimization.
      const nameList = [...names];
      const resolved = secretStore.resolveMany
        ? await secretStore.resolveMany(nameList)
        : await resolveEach({ secretStore, names: nameList });

      // Build the env by substituting templates in each mapping value.
      const env: Record<string, string> = {};
      for (const [envName, template] of Object.entries(normalized)) {
        env[envName] = substituteTemplate({ template, resolved });
      }

      const masking = createMaskingContext({ values: resolved.values() });
      return { env, masking };
    },
  };
}

/**
 * Fallback batch resolution for a {@link SecretStore} without a native
 * `resolveMany`: resolve each distinct name via the single `resolve`.
 */
async function resolveEach({
  secretStore,
  names,
}: {
  secretStore: SecretStore;
  names: string[];
}): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  for (const name of names) {
    resolved.set(name, await secretStore.resolve(name));
  }
  return resolved;
}

const TEMPLATE_RE = /\$\{\{\s*secrets\.([a-zA-Z0-9_-]+)\s*\}\}/g;

function substituteTemplate({
  template,
  resolved,
}: {
  template: string;
  resolved: Map<string, string>;
}): string {
  TEMPLATE_RE.lastIndex = 0;
  return template.replaceAll(TEMPLATE_RE, (_full, name: string) => {
    const value = resolved.get(name);
    if (value === undefined) {
      throw new Error(`Required secret not available: ${name}`);
    }
    return value;
  });
}
