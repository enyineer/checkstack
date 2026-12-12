import type { z } from "zod";

/** Field problems by result field path, then by override key. */
export type FieldOverrideErrors = Record<string, Record<string, string>>;

/** The outcome of checking anomaly settings before a save. */
export type SettingsCheck<T> =
  | { ok: true; value: T }
  | { ok: false; fieldErrors: FieldOverrideErrors; formError: string };

/**
 * Validate the panel's values with the exact schema the server uses
 * (`AnomalySettingsSchema` / `PartialAnomalySettingsSchema`) before saving.
 * Problems inside `fieldOverrides.<path>.<key>` go to that row's field; any
 * other problem becomes the panel's error line. Validation never goes in a
 * toast.
 */
export function checkAnomalySettings<S extends z.ZodType>({
  schema,
  values,
}: {
  schema: S;
  values: unknown;
}): SettingsCheck<z.output<S>> {
  const parsed = schema.safeParse(values);
  if (parsed.success) return { ok: true, value: parsed.data };
  const fieldErrors: FieldOverrideErrors = {};
  const other: string[] = [];
  for (const issue of parsed.error.issues) {
    const [root, fieldPath, key] = issue.path;
    if (root === "fieldOverrides" && typeof fieldPath === "string" && typeof key === "string") {
      const row = (fieldErrors[fieldPath] ??= {});
      row[key] ??= issue.message;
    } else {
      other.push(issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message);
    }
  }
  const rows = Object.keys(fieldErrors).length;
  const formError = [
    ...(rows > 0
      ? [`Fix the highlighted ${rows === 1 ? "field" : "fields"} (${Object.keys(fieldErrors).join(", ")}).`]
      : []),
    ...other,
  ].join(" ");
  return { ok: false, fieldErrors, formError };
}
