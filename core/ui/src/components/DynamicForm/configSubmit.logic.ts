import { extractErrorMessage } from "@checkstack/common";
import type { JsonSchema } from "./types";
import { validateAgainstJsonSchema } from "./schemaValidation.logic";
import { getAjv, loadAjv } from "./ajv-loader";
import {
  deriveServerFieldErrors,
  omitKeepExistingSecrets,
  parseServerValidationData,
  type FieldErrorMap,
} from "./validation.logic";

/**
 * Check a config form (a server-served JSON Schema rendered by `DynamicForm`)
 * before it is sent. Invalid: every problem keyed by its field, so the editor
 * shows them inline instead of silently doing nothing. Valid: the config to
 * send, with blank keep-existing secrets left out (the server keeps them).
 */
export function prepareConfigSubmit({
  schema,
  value,
  stored,
  keepExistingSecretFields = [],
}: {
  schema: JsonSchema;
  value: Record<string, unknown>;
  /**
   * The saved config the form started from (edit mode). A field still holding
   * its saved value may exceed a limit that was tightened after it was saved.
   */
  stored?: Record<string, unknown>;
  keepExistingSecretFields?: string[];
}):
  | { ok: true; config: Record<string, unknown> }
  | { ok: false; errors: FieldErrorMap; loading?: true } {
  // The JSON-Schema validator loads lazily. Never report "valid" while it is
  // still loading: block the submit (the caller can retry in a moment).
  if (!getAjv()) {
    void loadAjv();
    return { ok: false, errors: {}, loading: true };
  }
  const problems = validateAgainstJsonSchema({ schema, value, stored, keepExistingSecretFields });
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
 * Map a rejected save of a config form: field issues (the server's
 * `CONFIG_VALIDATION` payload) go inline, anything else (an unknown type, a
 * network error, an issue on no rendered field) becomes the form message.
 */
export function configSaveErrors({
  schema,
  error,
  fallback,
}: {
  schema: JsonSchema;
  error: unknown;
  /** Message when the error carries none. */
  fallback: string;
}): { fieldErrors: FieldErrorMap; message: string | undefined } {
  const data = error && typeof error === "object" && "data" in error ? error.data : undefined;
  const parsed = parseServerValidationData(data);
  const message = extractErrorMessage(error, fallback);
  if (!parsed) return { fieldErrors: {}, message };
  const { mapped, unmapped } = deriveServerFieldErrors({ issues: parsed.issues, schema });
  if (unmapped.length > 0) return { fieldErrors: mapped, message: unmapped.join(" ") };
  return {
    fieldErrors: mapped,
    message: Object.keys(mapped).length === 0 ? message : undefined,
  };
}
