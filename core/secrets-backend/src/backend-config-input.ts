import { z } from "zod";
import {
  isSecretClearSentinel,
  topLevelSecretFields,
  type FormDefinition,
} from "@checkstack/common";
import type { ConfigRegistryValidator } from "@checkstack/backend-api";
import { secretsBackendRegistry } from "@checkstack/secrets-common";
import type { SecretBackendRegistry } from "./secret-backend-registry";

/**
 * The secret fields of a backend's config form. The form API clears and keeps
 * secrets by field name, so a nested one is refused (at registration too).
 */
export function secretFieldKeys({ form }: { form: FormDefinition }): string[] {
  return topLevelSecretFields({
    schema: form.schema,
    label: "Settings of the store for secrets",
  });
}

/**
 * Validate a submitted backend config against the backend's form.
 *
 * Secret fields follow keep / replace / clear: an omitted or blank secret
 * keeps the stored value (it is left out of `values`), the form's clear
 * sentinel removes it (`clearSecrets`), anything else replaces it. Every issue
 * of an invalid config comes back at once.
 */
export function parseBackendConfig({
  form,
  config,
}: {
  form: FormDefinition;
  config: Record<string, unknown>;
}):
  | { ok: true; values: Record<string, unknown>; clearSecrets: string[] }
  | { ok: false; issues: z.core.$ZodIssue[] } {
  const secrets = new Set(secretFieldKeys({ form }));
  const clearSecrets: string[] = [];
  const submitted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (secrets.has(key)) {
      if (isSecretClearSentinel(value)) {
        clearSecrets.push(key);
        continue;
      }
      if (value === undefined || value === "") continue;
    }
    submitted[key] = value;
  }
  // A kept or cleared secret is valid whatever the form requires of it.
  const { schema } = form;
  const lenient = schema.extend(
    Object.fromEntries(
      [...secrets]
        .filter((key) => !(key in submitted))
        .map((key): [string, z.ZodType] => [key, z.unknown().optional()]),
    ),
  );
  const result = lenient.safeParse(submitted);
  if (!result.success) return { ok: false, issues: result.error.issues };
  const values: Record<string, unknown> = { ...result.data };
  for (const key of secrets) {
    if (!(key in submitted)) delete values[key];
  }
  return { ok: true, values, clearSecrets };
}

/**
 * The AI dry run's validator of `setBackendConfig` / `testBackend` configs:
 * checks the config against the backend's own connection form.
 */
export function createBackendConfigValidator({
  backends,
}: {
  backends: Pick<SecretBackendRegistry, "list">;
}): ConfigRegistryValidator {
  const configurable = () => backends.list().filter((backend) => backend.connection !== undefined);
  return {
    registry: secretsBackendRegistry,
    schemaOf: ({ typeId }) => {
      const schema: z.ZodType | undefined = configurable().find(
        (backend) => backend.id === typeId,
      )?.connection?.form.schema;
      return schema;
    },
    typeIds: () => configurable().map((backend) => backend.id),
  };
}
