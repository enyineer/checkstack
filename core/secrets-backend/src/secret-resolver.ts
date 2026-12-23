export { type SecretResolutionResult } from "@checkstack/backend-api";
import { type SecretResolutionResult } from "@checkstack/backend-api";
import type { z } from "zod";
import { SECRET_TEMPLATE_REGEX } from "@checkstack/secrets-common";
import {
  visitConfigSecrets,
  type SecretPathSegment,
} from "@checkstack/backend-api";

/**
 * Interface for resolving secret names to their decrypted values.
 * Promoted out of `@checkstack/gitops-backend`.
 */
export interface SecretStore {
  resolve: (name: string) => Promise<string>;
  /**
   * Resolve many secret names in one batch. Optional — implementations
   * backed by the active backend override this to resolve the active
   * backend id ONCE for the whole batch (instead of the per-name config
   * read `resolve` incurs), returning a `name → value` map keyed by the
   * distinct input names. Throws `Secret not found: NAME` on any absent
   * name, matching `resolve`. Callers that need a batch but face a store
   * without this method fall back to looping `resolve`.
   */
  resolveMany?: (names: string[]) => Promise<Map<string, string>>;
}

/**
 * Schema-driven secret resolver.
 *
 * Walks a Zod schema to find fields annotated with
 * `secret()`, then resolves
 * `${{ secrets.NAME }}` templates **only** in those fields. Non-secret
 * fields are returned as-is, preventing accidental leaks into display
 * fields. Templates in non-secret fields are reported as warnings.
 *
 * Supports full-value templates and inline interpolation:
 * - `"${{ secrets.DB_PASS }}"` → `"actual-password"`
 * - `"postgres://u:${{ secrets.PASS }}@host/db"` → interpolated
 */
export async function resolveSecretsBySchema<T = unknown>(params: {
  value: T;
  schema: z.ZodTypeAny;
  secretStore: SecretStore;
}): Promise<SecretResolutionResult<T>> {
  const { value, schema, secretStore } = params;
  const secretPaths = new Set<string>();
  const resolved = await visitConfigSecrets({
    schema,
    data: value,
    visit: async ({ path, value: current }) => {
      secretPaths.add(JSON.stringify(path));
      return resolveTemplateString({ value: current, secretStore });
    },
  });
  const warnings = findMisplacedTemplates({ value, secretPaths });
  return { resolved: resolved as T, warnings };
}

/** One warning per secret template that sits in a field that is not a secret. */
function findMisplacedTemplates({
  value,
  secretPaths,
}: {
  value: unknown;
  secretPaths: ReadonlySet<string>;
}): string[] {
  const warnings: string[] = [];
  const walk = (node: unknown, path: SecretPathSegment[], label: string) => {
    if (typeof node === "string") {
      if (
        containsSecretTemplate(node) &&
        !secretPaths.has(JSON.stringify(path))
      ) {
        warnings.push(
          `Field "${label || "(root)"}" contains a secret template but is not marked as a secret field. ` +
            `Add secret() to the schema for this field to enable resolution.`,
        );
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const [index, item] of node.entries()) {
        walk(item, [...path, index], `${label}[${index}]`);
      }
      return;
    }
    if (typeof node === "object" && node !== null) {
      for (const [key, child] of Object.entries(node)) {
        walk(child, [...path, key], label ? `${label}.${key}` : key);
      }
    }
  };
  walk(value, [], "");
  return warnings;
}

/** Quick check whether a string contains any `${{ secrets.NAME }}` pattern. */
function containsSecretTemplate(value: string): boolean {
  SECRET_TEMPLATE_REGEX.lastIndex = 0;
  return SECRET_TEMPLATE_REGEX.test(value);
}

// ─── Template Resolution ───────────────────────────────────────────────────

/**
 * Resolves all `${{ secrets.NAME }}` patterns in a string. Each unique
 * secret name is resolved once (cached per call) to avoid duplicate
 * lookups.
 */
async function resolveTemplateString(params: {
  value: string;
  secretStore: SecretStore;
}): Promise<string> {
  const { value, secretStore } = params;

  const secretNames = new Set<string>();
  SECRET_TEMPLATE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SECRET_TEMPLATE_REGEX.exec(value)) !== null) {
    secretNames.add(match[1]);
  }

  if (secretNames.size === 0) {
    return value;
  }

  const resolvedValues = new Map<string, string>();
  for (const name of secretNames) {
    resolvedValues.set(name, await secretStore.resolve(name));
  }

  SECRET_TEMPLATE_REGEX.lastIndex = 0;
  return value.replaceAll(
    SECRET_TEMPLATE_REGEX,
    (_fullMatch, secretName: string) => resolvedValues.get(secretName)!,
  );
}
