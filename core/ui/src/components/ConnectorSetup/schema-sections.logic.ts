import type { EditorIssue } from "../EditorPage";
import { prepareConfigSubmit } from "../DynamicForm/configSubmit.logic";
import type { JsonSchema, JsonSchemaProperty } from "../DynamicForm/types";

/**
 * Pure rules of the connector setup kit: cutting a config schema into the
 * editor-page sections it declares (`x-sections`), merging one section's form
 * value back, summarising a section on one line and turning validation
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

/** `300` seconds -> `5m`. */
export function formatSecondsShort({ seconds }: { seconds: number }): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds % 3600 === 0) return `${seconds / 3600}h`;
  return `${Math.floor(seconds / 60)}m`;
}

function describeValue({
  property,
  value,
}: {
  property: JsonSchemaProperty;
  value: unknown;
}): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const label = property.title ?? "";
  if (typeof value === "boolean") return value ? label : undefined;
  if (Array.isArray(value)) return value.length === 0 ? undefined : `${value.length} ${label.toLowerCase()}`;
  if (typeof value === "string" && property["x-enum-labels"]?.[value]) {
    return property["x-enum-labels"][value].label;
  }
  if (typeof value === "number" && property["x-duration"]) {
    return `every ${formatSecondsShort({ seconds: value })}`;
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
      const label = property.title ?? key;
      if (typeof current === "string" && current.trim() !== "") parts.push(`${label} set`);
      else if (keptSecrets.includes(key)) parts.push(`${label} stored`);
      else parts.push(`No ${label.toLowerCase()}`);
      continue;
    }
    const described = describeValue({ property, value: current });
    if (described) parts.push(described);
  }
  return parts.length === 0 ? "Not set yet" : parts.join(", ");
}

/**
 * The DOM id of the config field at a validation `path` (`allowList.0.name`),
 * as the form renders it: a top-level field is `<idPrefix>-<key>`, an
 * object's child appends `.<key>`, an array item appends `[<index>]`. So the
 * path `allowList.0.name` is `<idPrefix>-allowList[0].name`. `idPrefix` is
 * the one given to the section forms.
 */
export function schemaFieldAnchor({ idPrefix, path }: { idPrefix: string; path: string }): string {
  const [key = path, ...rest] = path.split(".");
  let id = `${idPrefix}-${key}`;
  for (const segment of rest) {
    id = /^\d+$/.test(segment) ? `${id}[${segment}]` : `${id}.${segment}`;
  }
  return id;
}

/** One nesting step at the end of a field id: `.child` or `[index]`. */
const LAST_NESTED_SEGMENT = /(?:\.[^.[\]]+|\[\d+\])$/;

/**
 * An anchor and its ancestors, deepest first:
 * `p-a[0].b` -> `p-a[0].b`, `p-a[0]`, `p-a`. An anchor outside the field
 * namespace (a section, the type picker) is its own only entry.
 */
export function schemaAnchorChain({ idPrefix, anchor }: { idPrefix: string; anchor: string }): string[] {
  if (!anchor.startsWith(`${idPrefix}-`)) return [anchor];
  const chain = [anchor];
  let current = anchor;
  while (LAST_NESTED_SEGMENT.test(current)) {
    current = current.replace(LAST_NESTED_SEGMENT, "");
    chain.push(current);
  }
  return chain;
}

/**
 * Where a jump to `anchor` lands: the deepest field of its chain that is on
 * the page (`exists`), else the nearest ancestor that is, else the top-level
 * field. A nested error then focuses its own input, not its parent's.
 */
export function resolveSchemaAnchor({
  idPrefix,
  anchor,
  exists,
}: {
  idPrefix: string;
  anchor: string;
  exists: (id: string) => boolean;
}): string {
  const chain = schemaAnchorChain({ idPrefix, anchor });
  return chain.find((id) => exists(id)) ?? chain.at(-1) ?? anchor;
}

/**
 * What blocks the save, each anchored on its field: every invalid config
 * field in section order. Messages name the field. A nested error is
 * anchored on its own (deepest) field id; resolve it with
 * `resolveSchemaAnchor` when jumping, since a nested input may not render.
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
      const key = path.split(".")[0] ?? path;
      const label = section.schema.properties?.[key]?.title ?? key;
      issues.push({
        section: section.id,
        anchor: schemaFieldAnchor({ idPrefix, path }),
        message: message.includes(label) ? message.replace(/\.$/, "") : `${label}: ${message.replace(/\.$/, "")}`,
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
    const section = sectionOfFieldPath({ sections, path });
    if (section === undefined) continue;
    issues.push({ section, anchor: schemaFieldAnchor({ idPrefix, path }), message });
  }
  return issues;
}
