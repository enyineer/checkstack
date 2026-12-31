import type { JsonSchema, JsonSchemaProperty } from "./types";
import { fieldLabel, isFieldHiddenByCondition, isFieldRequired } from "./utils";
import { deriveClientFieldErrors } from "./validation.logic";

/** One field placed in the layout. */
export interface LaidOutField {
  key: string;
  propSchema: JsonSchemaProperty;
}

/** One section of the layout: its main fields and its "More options". */
export interface LaidOutSection {
  /** `undefined` for the implicit section of fields that name none. */
  id: string | undefined;
  title: string | undefined;
  description: string | undefined;
  fields: LaidOutField[];
  advanced: LaidOutField[];
}

/**
 * A part of a form, for a page that splits one schema across places:
 * `essential` = the fields the user must fill (required, no default);
 * `rest` = every other field, flat (no nested "More options"). Omit for
 * the whole form.
 */
export type FormPart = "essential" | "rest";

/** Whether a field belongs to a form part. */
export function isInFormPart({
  key,
  schema,
  part,
}: {
  key: string;
  schema: JsonSchema;
  part: FormPart | undefined;
}): boolean {
  if (part === undefined) return true;
  const essential = isFieldRequired({ key, required: schema.required, propSchema: schema.properties?.[key] });
  return part === "essential" ? essential : !essential;
}

/** Whether a field is shown for the current values. */
export function isFieldVisible({
  propSchema,
  values,
}: {
  propSchema: JsonSchemaProperty;
  values: Record<string, unknown>;
}): boolean {
  if (propSchema["x-hidden"]) return false;
  const hiddenWhen = propSchema["x-hidden-when"];
  if (hiddenWhen && isFieldHiddenByCondition(hiddenWhen, values)) return false;
  return true;
}

/**
 * Lay the visible fields of a schema out in sections. Sections come from
 * the root `x-sections` (`defineForm`) in declared order; a field without
 * `x-section` (or naming an unknown one) lands in a leading untitled section.
 * Within a section, fields are ordered by `x-order` (then declaration order)
 * and `x-advanced` fields move under "More options". Empty sections are
 * dropped.
 */
export function layoutForm({
  schema,
  values,
  part,
}: {
  schema: JsonSchema;
  values: Record<string, unknown>;
  /** Only this part of the form (see {@link FormPart}). */
  part?: FormPart;
}): LaidOutSection[] {
  const declared = schema["x-sections"] ?? [];
  const known = new Set(declared.map((section) => section.id));
  const sections: LaidOutSection[] = [
    { id: undefined, title: undefined, description: undefined, fields: [], advanced: [] },
    ...declared.map((section) => ({
      id: section.id,
      title: section.title,
      description: section.description,
      fields: [] as LaidOutField[],
      advanced: [] as LaidOutField[],
    })),
  ];
  const byId = new Map(sections.map((section) => [section.id, section]));

  const entries = Object.entries(schema.properties ?? {}).map(
    ([key, propSchema], index) => ({ key, propSchema, index }),
  );
  entries.sort((a, b) => {
    const orderA = a.propSchema["x-order"] ?? Number.POSITIVE_INFINITY;
    const orderB = b.propSchema["x-order"] ?? Number.POSITIVE_INFINITY;
    return orderA === orderB ? a.index - b.index : orderA - orderB;
  });

  for (const { key, propSchema } of entries) {
    if (!isFieldVisible({ propSchema, values })) continue;
    if (!isInFormPart({ key, schema, part })) continue;
    const sectionId = propSchema["x-section"];
    const section = byId.get(sectionId !== undefined && known.has(sectionId) ? sectionId : undefined);
    if (!section) continue;
    // The rest part is itself the page's "More options": no nested one.
    (propSchema["x-advanced"] && part !== "rest" ? section.advanced : section.fields).push({ key, propSchema });
  }
  return sections.filter((section) => section.fields.length > 0 || section.advanced.length > 0);
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** An empty list or record: nothing was entered, whichever of the two it is. */
function isEmptyCollection(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  return Object.keys(value).length === 0;
}

/**
 * The labels of the "More options" fields whose value differs from the
 * default, so a collapsed "More options" still says what was changed.
 */
export function changedAdvancedLabels({
  advanced,
  values,
}: {
  advanced: readonly LaidOutField[];
  values: Record<string, unknown>;
}): string[] {
  const out: string[] = [];
  for (const { key, propSchema } of advanced) {
    const value = values[key];
    if (value === undefined || value === "") continue;
    if (propSchema.default !== undefined && sameValue(value, propSchema.default)) continue;
    if (propSchema.default === undefined && isEmptyCollection(value)) continue;
    out.push(fieldLabel({ key, propSchema }));
  }
  return out;
}

/** Whether any field of the list has a shown error (by exact key or a nested path). */
export function hasErrorIn({
  fields,
  errors,
}: {
  fields: readonly LaidOutField[];
  errors: Readonly<Record<string, string>>;
}): boolean {
  const paths = Object.keys(errors);
  return fields.some(({ key }) =>
    paths.some((path) => path === key || path.startsWith(`${key}.`)),
  );
}

/**
 * The inline message for a top-level field: an exact match first, else the
 * first nested path (`key.child`) so a sub-field problem flags its parent.
 */
export function errorForField({
  key,
  errors,
}: {
  key: string;
  errors: Readonly<Record<string, string>> | undefined;
}): string | undefined {
  if (!errors) return undefined;
  if (errors[key] !== undefined) return errors[key];
  const nested = Object.keys(errors).find((path) => path.startsWith(`${key}.`));
  return nested === undefined ? undefined : errors[nested];
}

/**
 * Every problem inside a top-level field's value, with its path relative to
 * the field. `errors` is the form's flat map (`steps.2.url` -> message); the
 * path is split on dots and all-digit segments become array indexes, so a
 * renderer can map `[2, "url"]` to the third step card. An exact match on
 * the key is a problem of the whole field (empty path).
 */
export function issuesForField({
  key,
  errors,
}: {
  key: string;
  errors: Readonly<Record<string, string>> | undefined;
}): Array<{ path: Array<string | number>; message: string }> {
  if (!errors) return [];
  const issues: Array<{ path: Array<string | number>; message: string }> = [];
  for (const [path, message] of Object.entries(errors)) {
    if (path === key) {
      issues.push({ path: [], message });
    } else if (path.startsWith(`${key}.`)) {
      issues.push({
        path: path
          .slice(key.length + 1)
          .split(".")
          .map((segment) => (/^\d+$/.test(segment) ? Number(segment) : segment)),
        message,
      });
    }
  }
  return issues;
}

/**
 * What a part of a form holds right now, for a page's own "More options"
 * around it: how many fields it shows, the labels of values changed from
 * their defaults (named while collapsed) and whether any of its fields is
 * invalid (so it opens by itself after a save attempt).
 */
export function describeFormPart({
  schema,
  values,
  part,
  keepExistingSecretFields,
}: {
  schema: JsonSchema;
  values: Record<string, unknown>;
  part: FormPart;
  keepExistingSecretFields?: string[];
}): { fieldCount: number; changed: string[]; hasErrors: boolean } {
  const fields = layoutForm({ schema, values, part }).flatMap((section) => [...section.fields, ...section.advanced]);
  const errors = deriveClientFieldErrors({ schema, value: values, keepExistingSecretFields });
  return {
    fieldCount: fields.length,
    changed: changedAdvancedLabels({ advanced: fields, values }),
    hasErrors: hasErrorIn({ fields, errors }),
  };
}
