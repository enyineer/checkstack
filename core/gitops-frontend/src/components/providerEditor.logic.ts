import { extractErrorMessage } from "@checkstack/common";
import {
  deriveServerFieldErrors,
  omitKeepExistingSecrets,
  parseServerValidationData,
  validateAgainstJsonSchema,
  type FieldErrorMap,
  type JsonSchema,
} from "@checkstack/ui";

/** A provider as `listProviders` returns it (the fields the editor reads). */
export interface EditableProvider {
  id: string;
  type: string;
  target: string;
  pathPattern: string;
  baseUrl: string | null;
  hasAuthToken: boolean;
  syncInterval: number;
  deletionPolicy: string;
}

/**
 * The config form value an opening editor starts from (a new provider starts
 * empty; the form fills in its schema defaults).
 */
export function providerInitialConfig({
  provider,
}: {
  provider?: EditableProvider;
}): Record<string, unknown> {
  if (!provider) return {};
  return {
    target: provider.target,
    pathPattern: provider.pathPattern,
    syncInterval: provider.syncInterval,
    deletionPolicy: provider.deletionPolicy,
    ...(provider.baseUrl ? { baseUrl: provider.baseUrl } : {}),
  };
}

/** Secret fields whose stored value a blank input keeps (edit mode only). */
export function providerKeptSecrets({ provider }: { provider?: EditableProvider }): string[] {
  return provider?.hasAuthToken ? ["authToken"] : [];
}

/**
 * Check the form before it is sent. Invalid: every problem keyed by field, so
 * the editor shows them inline (never a silent no-op). Valid: the config to
 * send, with a blank kept token left out (the server keeps the stored one).
 */
export function prepareProviderConfig({
  schema,
  value,
  keepExistingSecretFields,
}: {
  schema: JsonSchema;
  value: Record<string, unknown>;
  keepExistingSecretFields: string[];
}): { ok: true; config: Record<string, unknown> } | { ok: false; errors: FieldErrorMap } {
  const problems = validateAgainstJsonSchema({ schema, value, keepExistingSecretFields });
  if (problems.length > 0) {
    const errors: FieldErrorMap = {};
    for (const problem of problems) errors[problem.path] ??= problem.message;
    return { ok: false, errors };
  }
  return {
    ok: true,
    config: omitKeepExistingSecrets({ schema, value, keepExistingSecretFields }),
  };
}

/**
 * Map a rejected save onto the form: field issues inline, anything else (an
 * unknown type, a network error) as the form-level message.
 */
export function providerSaveErrors({
  schema,
  error,
}: {
  schema: JsonSchema;
  error: unknown;
}): { fieldErrors: FieldErrorMap; message: string | undefined } {
  const data = error && typeof error === "object" && "data" in error ? error.data : undefined;
  const parsed = parseServerValidationData(data);
  const fallback = extractErrorMessage(error, "Saving the provider failed.");
  if (!parsed) return { fieldErrors: {}, message: fallback };
  const { mapped, unmapped } = deriveServerFieldErrors({ issues: parsed.issues, schema });
  return {
    fieldErrors: mapped,
    message:
      unmapped.length > 0
        ? unmapped.join(" ")
        : Object.keys(mapped).length === 0
          ? fallback
          : undefined,
  };
}
