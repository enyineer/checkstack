import { requiredMessage } from "@checkstack/common";

/**
 * The rules of the incident editor, kept out of the page so they are testable.
 */

/** The fields of the incident editor that carry inline validation. */
export type IncidentFieldKey = "title" | "systems";

/**
 * Per-field error map for the incident editor. Mirrors the DynamicForm
 * approach: a single map is the source of truth for both the inline messages
 * rendered under each field and submit-validity (valid iff the map is empty).
 * Keys are omitted when the field is valid so callers can check
 * `Object.keys(errors).length === 0`.
 */
export function deriveIncidentFieldErrors({
  title,
  selectedSystemCount,
}: {
  title: string;
  selectedSystemCount: number;
}): Partial<Record<IncidentFieldKey, string>> {
  const errors: Partial<Record<IncidentFieldKey, string>> = {};
  if (!title.trim()) {
    errors.title = requiredMessage({ field: "title" });
  }
  if (selectedSystemCount === 0) {
    errors.systems = requiredMessage({ field: "at least one system", verb: "choose" });
  }
  return errors;
}
