import {
  configSaveErrors,
  prepareConfigSubmit,
  type EditorIssue,
  type FieldErrorMap,
  type JsonSchema,
  type JsonSchemaProperty,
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
  /** The provider's type-specific config (allow-list, team defaults). */
  config?: Record<string, unknown>;
}

/**
 * The config form value an opening editor starts from (a new provider starts
 * empty; the form fills in its schema defaults). The type-specific config
 * (for example a Backstage allow-list) is merged in, so editing a provider
 * shows every field its type declares.
 */
export function providerInitialConfig({
  provider,
}: {
  provider?: EditableProvider;
}): Record<string, unknown> {
  if (!provider) return {};
  return {
    ...provider.config,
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

/** Check the form before it is sent (see `prepareConfigSubmit`). */
export { prepareConfigSubmit as prepareProviderConfig } from "@checkstack/ui";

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
  return configSaveErrors({ schema, error, fallback: "Saving the provider failed." });
}

// ─── Full-page editor ───────────────────────────────────────────────────────

/** Anchor prefix of the provider editor's sections. */
export const PROVIDER_EDITOR_PREFIX = "gp";
/** Prefix of the config fields' DOM ids (`gp-field-<key>`). */
export const PROVIDER_FIELD_PREFIX = "gp-field";
/** DOM id of the provider type picker. */
export const PROVIDER_TYPE_ANCHOR = "gp-type";
/** The editor's first section: which host the provider reads from. */
export const PROVIDER_SOURCE_SECTION = "source";

/**
 * One editor section cut from a provider type's config form: the fields of
 * one `defineForm` section (Repository, Access, Sync, ...) as a schema of
 * their own, so each renders in its own page section.
 */
export interface ProviderFormSection {
  id: string;
  title: string;
  description?: string;
  /** The top-level config keys this section owns. */
  keys: string[];
  schema: JsonSchema;
}

/** Fields of a form that declares no (or an unknown) section. */
const GENERAL_SECTION = { id: "settings", title: "Settings" };

/**
 * Split a provider type's config schema into its declared sections, in
 * order. A field without a known section lands in a leading "Settings"
 * section; empty sections are dropped. Each part keeps the root schema's
 * other keywords, so it validates and renders like the whole form.
 */
export function splitProviderSchema({ schema }: { schema: JsonSchema }): ProviderFormSection[] {
  const { "x-sections": declared = [], properties = {}, required = [], ...rest } = schema;
  const known = new Set(declared.map((section) => section.id));
  const groups = [
    { ...GENERAL_SECTION, description: undefined as string | undefined, keys: [] as string[] },
    ...declared.map((section) => ({
      id: section.id,
      title: section.title,
      description: section.description,
      keys: [] as string[],
    })),
  ];
  for (const [key, property] of Object.entries(properties)) {
    const sectionId = property["x-section"];
    const target = sectionId !== undefined && known.has(sectionId) ? sectionId : GENERAL_SECTION.id;
    groups.find((group) => group.id === target)?.keys.push(key);
  }
  return groups
    .filter((group) => group.keys.length > 0)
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
export function formatSeconds(seconds: number): string {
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
  if (typeof value === "number" && property["x-duration"]) return `every ${formatSeconds(value)}`;
  if (typeof value === "object") return undefined;
  return String(value);
}

/**
 * The one line a collapsed section shows: its set values, in field order. A
 * secret never shows its value: "stored" (kept from the last save) or "set".
 */
export function providerSectionSummary({
  section,
  value,
  keepExistingSecretFields,
}: {
  section: ProviderFormSection;
  value: Record<string, unknown>;
  keepExistingSecretFields: readonly string[];
}): string {
  const parts: string[] = [];
  for (const key of section.keys) {
    const property = section.schema.properties?.[key];
    if (!property || property["x-hidden"]) continue;
    const current = value[key];
    if (property["x-secret"]) {
      const label = property.title ?? key;
      if (typeof current === "string" && current.trim() !== "") parts.push(`${label} set`);
      else if (keepExistingSecretFields.includes(key)) parts.push(`${label} stored`);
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
 * as the form renders it: a top-level field is `gp-field-<key>`, an object's
 * child appends `.<key>`, an array item appends `[<index>]`. So the path
 * `allowList.0.name` is `gp-field-allowList[0].name`.
 */
export function providerFieldAnchor({ path }: { path: string }): string {
  const [key = path, ...rest] = path.split(".");
  let id = `${PROVIDER_FIELD_PREFIX}-${key}`;
  for (const segment of rest) {
    id = /^\d+$/.test(segment) ? `${id}[${segment}]` : `${id}.${segment}`;
  }
  return id;
}

/** One nesting step at the end of a field id: `.child` or `[index]`. */
const LAST_NESTED_SEGMENT = /(?:\.[^.[\]]+|\[\d+\])$/;

/**
 * An anchor and its ancestors, deepest first:
 * `gp-field-a[0].b` -> `gp-field-a[0].b`, `gp-field-a[0]`, `gp-field-a`.
 * Any other anchor (a section, the type picker) is its own only entry.
 */
export function providerAnchorChain({ anchor }: { anchor: string }): string[] {
  if (!anchor.startsWith(`${PROVIDER_FIELD_PREFIX}-`)) return [anchor];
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
export function resolveProviderAnchor({
  anchor,
  exists,
}: {
  anchor: string;
  exists: (id: string) => boolean;
}): string {
  const chain = providerAnchorChain({ anchor });
  return chain.find((id) => exists(id)) ?? chain.at(-1) ?? anchor;
}

/**
 * What blocks the save, each anchored on its field: no type picked, then
 * every invalid config field in section order. Messages name the field. A
 * nested error is anchored on its own (deepest) field id; resolve it with
 * `resolveProviderAnchor` when jumping, since a nested input may not render.
 */
export function providerEditorIssues({
  typeId,
  sections,
  value,
  keepExistingSecretFields,
}: {
  typeId: string | undefined;
  sections: readonly ProviderFormSection[];
  value: Record<string, unknown>;
  keepExistingSecretFields: string[];
}): EditorIssue[] {
  if (!typeId) {
    return [
      { section: PROVIDER_SOURCE_SECTION, anchor: PROVIDER_TYPE_ANCHOR, message: "Choose a provider type" },
    ];
  }
  const issues: EditorIssue[] = [];
  for (const section of sections) {
    const prepared = prepareConfigSubmit({ schema: section.schema, value, keepExistingSecretFields });
    if (prepared.ok) continue;
    for (const [path, message] of Object.entries(prepared.errors)) {
      const key = path.split(".")[0] ?? path;
      const label = section.schema.properties?.[key]?.title ?? key;
      issues.push({
        section: section.id,
        anchor: providerFieldAnchor({ path }),
        message: message.includes(label) ? message.replace(/\.$/, "") : `${label}: ${message.replace(/\.$/, "")}`,
      });
    }
  }
  return issues;
}

/** The save bar's line: what saving does. */
export function providerSaveSummary({
  mode,
  typeLabel,
  value,
}: {
  mode: "create" | "edit";
  typeLabel: string | undefined;
  value: Record<string, unknown>;
}): string {
  const target = typeof value.target === "string" && value.target.trim() !== "" ? value.target.trim() : undefined;
  const interval = typeof value.syncInterval === "number" ? ` every ${formatSeconds(value.syncInterval)}` : "";
  const what = typeLabel ? `${typeLabel} provider` : "provider";
  if (mode === "edit") return `Saves the ${what}${target ? ` for ${target}` : ""}. The next sync uses the new settings.`;
  return `Adds a ${what}${target ? ` that syncs ${target}${interval}` : ""}.`;
}

/** A blank input and a missing key mean the same. */
const isBlank = (entry: unknown): boolean => entry === undefined || entry === "";

/** Whether the draft differs from what the editor opened with. */
export function providerEditorDirty({
  initial,
  value,
}: {
  initial: Record<string, unknown>;
  value: Record<string, unknown>;
}): boolean {
  const keys = new Set([...Object.keys(initial), ...Object.keys(value)]);
  for (const key of keys) {
    const before = initial[key];
    const after = value[key];
    if (isBlank(before) && isBlank(after)) continue;
    if (JSON.stringify(before) !== JSON.stringify(after)) return true;
  }
  return false;
}
