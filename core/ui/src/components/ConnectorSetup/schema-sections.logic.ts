import { formatDuration, midSentence, storedDurationToMs } from "@checkstack/common";
import { fieldIdForPath } from "../field-element";
import { listItemNoun, problemSentence } from "../DynamicForm/fieldMessages.logic";
import { fieldLabel } from "../DynamicForm/utils";
import type { EditorIssue } from "../EditorPage";
import { prepareConfigSubmit } from "../DynamicForm/configSubmit.logic";
import type { JsonSchema, JsonSchemaProperty } from "../DynamicForm/types";

/**
 * Pure rules of the connector setup kit: cutting a config schema into the
 * editor-page sections it declares (`x-sections`), merging one section's form
 * value back, summarizing a section on one line and turning validation
 * problems into save-bar issues. See `schema-sections.logic.test.ts`.
 */

/**
 * One editor section cut from a config schema: the fields of one
 * `defineForm` section (Repository, Access, Sync, ...) as a schema of their
 * own, so each renders in its own page section.
 */
export interface SchemaFormSection {
  id: string;
  title: string;
  description?: string;
  /** The top-level config keys this section owns. */
  keys: string[];
  schema: JsonSchema;
}

const GENERAL_TITLE = "Settings";

/** The id of the leading section for fields that name no section. */
function generalSectionId({ declaredIds }: { declaredIds: ReadonlySet<string> }): string {
  for (const candidate of ["settings", "general", "settings-other"]) {
    if (!declaredIds.has(candidate)) return candidate;
  }
  return "settings-fields";
}

/**
 * Split a config schema into its declared sections, in order. A field
 * without a known section lands in a leading "Settings" section (id
 * `settings`), so a schema with no `x-sections` is one section. Empty
 * sections and sections holding only `x-hidden` fields are dropped (a hidden
 * field is auto-populated, never edited). `x-advanced` fields stay in their
 * section: the section's form renders them under "More options". Each part
 * keeps the root schema's other keywords, so it validates and renders like
 * the whole form.
 */
export function splitSchemaSections({ schema }: { schema: JsonSchema }): SchemaFormSection[] {
  const { "x-sections": declared = [], properties = {}, required = [], ...rest } = schema;
  const known = new Set(declared.map((section) => section.id));
  const generalId = generalSectionId({ declaredIds: known });
  const groups = [
    { id: generalId, title: GENERAL_TITLE, description: undefined as string | undefined, keys: [] as string[] },
    ...declared.map((section) => ({
      id: section.id,
      title: section.title,
      description: section.description,
      keys: [] as string[],
    })),
  ];
  for (const [key, property] of Object.entries(properties)) {
    const sectionId = property["x-section"];
    const target = sectionId !== undefined && known.has(sectionId) ? sectionId : generalId;
    groups.find((group) => group.id === target)?.keys.push(key);
  }
  return groups
    .filter((group) => group.keys.some((key) => !properties[key]?.["x-hidden"]))
    .map((group) => ({
      id: group.id,
      title: group.title,
      ...(group.description === undefined ? {} : { description: group.description }),
      keys: group.keys,
      schema: {
        ...rest,
        properties: Object.fromEntries(group.keys.map((key) => [key, properties[key]!])),
        required: required.filter((key) => group.keys.includes(key)),
      } as JsonSchema,
    }));
}

/**
 * Take one section form's change into the whole config: only the section's
 * own keys are taken from `next` (a key it dropped is removed), so two
 * section forms filling their defaults at once never overwrite each other.
 */
export function mergeSectionValue({
  previous,
  next,
  keys,
}: {
  previous: Record<string, unknown>;
  next: Record<string, unknown>;
  keys: readonly string[];
}): Record<string, unknown> {
  const merged = { ...previous };
  for (const key of keys) {
    if (key in next && next[key] !== undefined) merged[key] = next[key];
    else delete merged[key];
  }
  return merged;
}

/** A time field that says how often something runs. */
const REPEATS = /interval|every|how often|frequency/i;

function describeValue({
  key,
  property,
  value,
}: {
  key: string;
  property: JsonSchemaProperty;
  value: unknown;
}): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const label = fieldLabel({ key, propSchema: property });
  if (typeof value === "boolean") return value ? label : undefined;
  if (Array.isArray(value)) {
    if (value.length === 0) return undefined;
    const noun = value.length === 1 ? listItemNoun({ label, propSchema: property }) : label;
    return `${value.length} ${midSentence({ text: noun })}`;
  }
  if (typeof value === "string" && property["x-enum-labels"]?.[value]) {
    return property["x-enum-labels"][value].label;
  }
  const duration = property["x-duration"];
  if (typeof value === "number" && duration) {
    const storedAs = typeof duration === "object" && duration.storedAs !== "object" ? duration.storedAs : "s";
    const text = formatDuration({ ms: storedDurationToMs({ value, storedAs: storedAs ?? "s" }) ?? 0 });
    return REPEATS.test(`${key} ${label}`) ? `every ${text}` : `${label} ${text}`;
  }
  if (typeof value === "object") return undefined;
  return String(value);
}

/**
 * The one line a collapsed section shows: its set values, in field order. A
 * secret never shows its value: "stored" (kept from the last save) or "set".
 */
export function schemaSectionSummary({
  section,
  value,
  keptSecrets = [],
}: {
  section: SchemaFormSection;
  value: Record<string, unknown>;
  /** Secret keys whose stored value a blank input keeps (edit mode). */
  keptSecrets?: readonly string[];
}): string {
  const parts: string[] = [];
  for (const key of section.keys) {
    const property = section.schema.properties?.[key];
    if (!property || property["x-hidden"]) continue;
    const current = value[key];
    if (property["x-secret"]) {
      const label = fieldLabel({ key, propSchema: property });
      if (typeof current === "string" && current.trim() !== "") parts.push(`${label} set`);
      else if (keptSecrets.includes(key)) parts.push(`${label} stored`);
      else parts.push(`No ${midSentence({ text: label })}`);
      continue;
    }
    const described = describeValue({ key, property, value: current });
    if (described) parts.push(described);
  }
  if (parts.length === 0) return "Not set yet";
  const line = parts.join(", ");
  return line.startsWith("every ") ? `E${line.slice(1)}` : line;
}

/**
 * The DOM id of the config field at a validation `path` (`allowList.0.name`),
 * as the form renders it: a top-level field is `<idPrefix>-<key>`, an
 * object's child appends `.<key>`, an array item appends `[<index>]`. So the
 * path `allowList.0.name` is `<idPrefix>-allowList[0].name`. `idPrefix` is
 * the one given to the section forms.
 */
export function schemaFieldAnchor({ idPrefix, path }: { idPrefix: string; path: string }): string {
  return fieldIdForPath({ idPrefix, path });
}

/**
 * What blocks the save, each anchored on its field: every invalid config
 * field in section order. Messages name the field and, for a nested one, its
 * place ("Step 2, URL: enter a full URL"). A nested error is anchored on its
 * own (deepest) field id; the jump falls back to the nearest field around it.
 * `section` is the issue's section id, so the save bar's counts and the
 * section index badges land on the right section.
 */
export function schemaSectionIssues({
  sections,
  value,
  stored,
  keptSecrets = [],
  idPrefix,
}: {
  sections: readonly SchemaFormSection[];
  value: Record<string, unknown>;
  /** The saved config being edited (see `prepareConfigSubmit`). */
  stored?: Record<string, unknown>;
  keptSecrets?: readonly string[];
  idPrefix: string;
}): EditorIssue[] {
  const issues: EditorIssue[] = [];
  for (const section of sections) {
    const prepared = prepareConfigSubmit({
      schema: section.schema,
      value,
      stored,
      keepExistingSecretFields: [...keptSecrets],
    });
    if (prepared.ok) continue;
    for (const [path, message] of Object.entries(prepared.errors)) {
      issues.push({
        section: section.id,
        anchor: schemaFieldAnchor({ idPrefix, path }),
        message: problemSentence({ schema: section.schema, path, message }),
      });
    }
  }
  return issues;
}

/**
 * Which section a server-side field error belongs to (by the top-level key of
 * its path), so a rejected save can open and badge that section.
 */
export function sectionOfFieldPath({
  sections,
  path,
}: {
  sections: readonly SchemaFormSection[];
  path: string;
}): string | undefined {
  const key = path.split(".")[0] ?? path;
  return sections.find((section) => section.keys.includes(key))?.id;
}

/**
 * Server-side field errors (from `configSaveErrors`) as save-bar issues, so
 * a failed save badges and links the sections that hold the offending fields.
 */
export function serverFieldIssues({
  sections,
  errors,
  idPrefix,
}: {
  sections: readonly SchemaFormSection[];
  errors: Readonly<Record<string, string>>;
  idPrefix: string;
}): EditorIssue[] {
  const issues: EditorIssue[] = [];
  for (const [path, message] of Object.entries(errors)) {
    const section = sections.find((entry) => entry.keys.includes(path.split(".")[0] ?? path));
    if (!section) continue;
    issues.push({
      section: section.id,
      anchor: schemaFieldAnchor({ idPrefix, path }),
      message: problemSentence({ schema: section.schema, path, message }),
    });
  }
  return issues;
}
