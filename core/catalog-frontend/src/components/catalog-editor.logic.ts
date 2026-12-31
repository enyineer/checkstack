import { extractErrorMessage, requiredMessage } from "@checkstack/common";
import { teamCreateErrorMessage } from "@checkstack/auth-frontend";
import { hasDuplicateKeys, type CustomFieldRow } from "./environment-fields.logic";

/**
 * The ONE error model of the catalog editors (system, group, environment):
 * per-field messages shown inline (FormError under the field), revealed on the
 * first submit, plus the save failure shown inline above the buttons. No toast
 * carries a validation or save error, and Save is never silently a no-op.
 */
export interface CatalogEditorErrors {
  name?: string;
  fields?: string;
}

export function deriveCatalogEditorErrors({
  name,
  fields,
}: {
  name: string;
  fields?: ReadonlyArray<CustomFieldRow>;
}): CatalogEditorErrors {
  return {
    ...(name.trim() === "" ? { name: requiredMessage({ field: "name" }) } : {}),
    ...(fields && hasDuplicateKeys(fields)
      ? { fields: "Each custom field key can appear once. Rename or remove the repeated key." }
      : {}),
  };
}

export function hasCatalogEditorErrors(errors: CatalogEditorErrors): boolean {
  return Object.keys(errors).length > 0;
}

/**
 * How a failed save is reported: an owning-team error belongs to the team
 * picker (`team`), anything else to the form (`form`).
 */
export function catalogSaveError({
  error,
  fallback,
}: {
  error: unknown;
  fallback: string;
}): { team: string } | { form: string } {
  const team = teamCreateErrorMessage(error);
  if (team) return { team };
  return { form: extractErrorMessage(error, fallback) };
}
