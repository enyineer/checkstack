import type { JsonSchema, JsonSchemaProperty } from "./types";

/**
 * "(stored in seconds)" tells the operator how the value is persisted, which
 * is irrelevant when the field lets them pick a unit. Dropped from every
 * description; "(stored in milliseconds, default 5 seconds)" keeps its default.
 */
export function stripStorageUnit(description: string): string {
  return description
    .replaceAll(
      / ?\(stored in (?:milli|micro)?(?:seconds?|minutes?|hours?|days?)\)/gi,
      "",
    )
    .replaceAll(
      /\(stored in (?:milli|micro)?(?:seconds?|minutes?|hours?|days?), ?([^)]*)\)/gi,
      "($1)",
    );
}

/**
 * Cleans a description string by removing textarea markers.
 * Returns undefined if the description is empty or just "textarea".
 */
export const getCleanDescription = (
  description?: string,
): string | undefined => {
  if (!description || description === "textarea") return;
  const cleaned = stripStorageUnit(description.replace("[textarea]", "")).trim();
  if (!cleaned) return;
  return cleaned;
};

/**
 * Extracts default values from a JSON schema recursively.
 */
export const extractDefaults = (
  schema: JsonSchema,
): Record<string, unknown> => {
  const defaults: Record<string, unknown> = {};

  if (!schema.properties) return defaults;

  for (const [key, propSchema] of Object.entries(schema.properties)) {
    if (propSchema.const !== undefined) {
      // A fixed key (a union's `type`) has one possible value.
      defaults[key] = propSchema.const;
    } else if (propSchema.default !== undefined) {
      defaults[key] = propSchema.default;
    } else if (propSchema.type === "object" && propSchema.properties) {
      // Recursively extract defaults for nested objects
      defaults[key] = extractDefaults(propSchema as JsonSchema);
    } else if (propSchema.type === "array") {
      // Arrays default to empty array
      defaults[key] = [];
    }
  }

  return defaults;
};

/**
 * Fill the schema's defaults into `value` for the keys it does not set yet.
 * `changed` is true only when a key was actually added: a value that already
 * has every key (in any order) is returned unchanged, so a form that applies
 * defaults on mount does not mark a loaded record as edited (UX critic M8:
 * a pristine status page showed "unsaved changes"). Pure.
 */
export function applySchemaDefaults({
  schema,
  value,
}: {
  schema: JsonSchema;
  value: Record<string, unknown>;
}): { value: Record<string, unknown>; changed: boolean } {
  const defaults = extractDefaults(schema);
  const missing = Object.keys(defaults).filter((key) => value[key] === undefined);
  if (missing.length === 0) return { value, changed: false };
  const filled = { ...value };
  for (const key of missing) filled[key] = defaults[key];
  return { value: filled, changed: true };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Put the fixed keys (`const`) of a schema into a value, at any depth, where
 * they are missing or hold something else. Returns the SAME object when
 * nothing had to change. Pure.
 */
export function applySchemaConstants({
  schema,
  value,
}: {
  schema: JsonSchema | JsonSchemaProperty;
  value: Record<string, unknown>;
}): Record<string, unknown> {
  let filled = value;
  const union = schema as JsonSchemaProperty;
  const variants = union.oneOf ?? union.anyOf ?? [];
  const node =
    variants.find((variant) =>
      Object.entries(variant.properties ?? {}).some(
        ([key, property]) => property.const !== undefined && property.const === value[key],
      ),
    ) ?? schema;
  for (const [key, propSchema] of Object.entries(node.properties ?? {})) {
    const current = filled[key];
    let next = current;
    if (propSchema.const !== undefined) next = propSchema.const;
    else if (isRecord(current)) next = applySchemaConstants({ schema: propSchema, value: current });
    else if (Array.isArray(current) && propSchema.items) {
      const { items } = propSchema;
      const entries = current.map((entry: unknown) =>
        isRecord(entry) ? applySchemaConstants({ schema: items, value: entry }) : entry,
      );
      if (entries.some((entry, index) => entry !== current[index])) next = entries;
    }
    if (next !== current) filled = { ...filled, [key]: next };
  }
  return filled;
}

/**
 * What a form puts into a value when it opens: the defaults of keys the value
 * does not have, and the fixed keys. The same value comes back unchanged (same
 * object) when nothing is missing. Pure.
 */
export function fillForm({
  schema,
  value,
}: {
  schema: JsonSchema;
  value: Record<string, unknown>;
}): Record<string, unknown> {
  return applySchemaConstants({ schema, value: applySchemaDefaults({ schema, value }).value });
}

/**
 * Check if a value is considered "empty" for validation purposes.
 * Used to determine if required fields are filled.
 */
export function isValueEmpty(
  val: unknown,
  propSchema: JsonSchemaProperty,
): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === "string" && val.trim() === "") return true;
  // For arrays, only consider empty if schema requires minimum items
  if (Array.isArray(val) && val.length === 0) {
    const minItems = (propSchema as JsonSchemaProperty & { minItems?: number }).minItems;
    if (minItems !== undefined && minItems > 0) return true;
    // Empty arrays are valid by default (e.g., optional mappings lists)
    return false;
  }
  // For objects (nested schemas), recursively check required fields
  if (propSchema.type === "object" && propSchema.properties) {
    const objVal = val as Record<string, unknown>;
    const requiredKeys = propSchema.required ?? [];
    for (const key of requiredKeys) {
      const nestedPropSchema = propSchema.properties[key];
      if (nestedPropSchema && isValueEmpty(objVal[key], nestedPropSchema)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Whether a nested object's schema-required children should display the
 * required `*` marker. A REQUIRED nested object always marks its required
 * children. An OPTIONAL nested object (e.g. an opt-in spend cap) only marks
 * them once the operator is actually providing the object (any child has a
 * non-empty value) — while it is empty, supplying it is optional, so its
 * children must not show `*` (the form is valid without any of them).
 */
export function nestedChildrenRequired({
  objectRequired,
  objectValue,
}: {
  objectRequired: boolean;
  objectValue: unknown;
}): boolean {
  if (objectRequired) return true;
  if (objectValue === null || typeof objectValue !== "object") return false;
  return Object.values(objectValue as Record<string, unknown>).some(
    (entry) => entry !== undefined && entry !== null && entry !== "",
  );
}

/**
 * Locate the value of the secret→env mapping field within an object's
 * properties by the `x-secret-env` annotation (NOT by a hard-coded field
 * name), and return it. Used to feed the inline script-test panel the same
 * `secretEnv` the sibling action declares, so a test injects placeholders /
 * overrides for those secrets. Returns `undefined` when no `x-secret-env`
 * field exists or its value isn't a record.
 */
export function findSecretEnvSibling({
  properties,
  values,
}: {
  properties: Record<string, JsonSchemaProperty> | undefined;
  values: Record<string, unknown> | undefined;
}): Record<string, string> | undefined {
  if (!properties || !values) return undefined;
  for (const [key, propSchema] of Object.entries(properties)) {
    if (propSchema["x-secret-env"] === true) {
      const value = values[key];
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const record: Record<string, string> = {};
        for (const [k, v] of Object.entries(value)) {
          if (typeof v === "string") record[k] = v;
        }
        return record;
      }
      return undefined;
    }
  }
  return undefined;
}

/**
 * Coerce a number/integer `<input>`'s raw string value into the form value.
 *
 * An empty input maps to `undefined` (not `NaN`), so the required-field path
 * handles emptiness rather than letting a `NaN` leak into form state. A
 * partially-typed value that does not yet parse to a finite number (e.g. "-",
 * "1.", "1e") also maps to `undefined` instead of `NaN`, so the field does not
 * thrash while typing. Only a value that parses to a finite number is coerced.
 */
export function coerceNumberInput({
  raw,
  isInteger,
}: {
  raw: string;
  isInteger: boolean;
}): number | undefined {
  if (raw.trim() === "") return undefined;
  const parsed = isInteger ? Number.parseInt(raw, 10) : Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Whether an array item is "non-trivial" — i.e. it holds at least one
 * user-entered value and therefore removing it warrants a confirmation gate.
 *
 * A just-added / empty row (all fields blank: `undefined`, `null`, empty/
 * whitespace string, empty array, or an object whose own values are all
 * trivial) is trivial, so it can be removed immediately without an annoying
 * confirm. Primitives that are blank are trivial; any other primitive
 * (including `false` and `0`) counts as a deliberately entered value.
 */
export function isArrayItemNonTrivial(item: unknown): boolean {
  if (item === undefined || item === null) return false;
  if (typeof item === "string") return item.trim() !== "";
  if (Array.isArray(item)) {
    return item.some((entry) => isArrayItemNonTrivial(entry));
  }
  if (typeof item === "object") {
    return Object.values(item).some((entry: unknown) =>
      isArrayItemNonTrivial(entry),
    );
  }
  // Numbers, booleans, bigints, etc. are deliberate values.
  return true;
}

/**
 * Compute the `formValues` a resolver inside an ARRAY ITEM should see. Array
 * items are objects whose own fields (e.g. a `labelFilters` row's `key`) must be
 * visible to that row's `x-options-resolver` fields ALONGSIDE the top-level form
 * values (e.g. `metricName`). We merge the row's own fields OVER the top-level
 * values so a row field shadows a same-named top-level field (correct row
 * scoping). Non-object items (primitive arrays) pass the top-level values
 * through unchanged.
 *
 * This is what lets an item field's dynamic options depend on its own row's
 * siblings: the `value` dropdown of a `{ key, value }` filter row resolves from
 * both the whole-form `metricName` and its OWN row's `key`. Its refetch also
 * tracks the row's `key` because `x-depends-on` reads the same merged object.
 */
export function scopeArrayItemFormValues({
  formValues,
  item,
}: {
  formValues: Record<string, unknown>;
  item: unknown;
}): Record<string, unknown> {
  if (item === null || typeof item !== "object" || Array.isArray(item)) {
    return formValues;
  }
  return { ...formValues, ...(item as Record<string, unknown>) };
}

/** Sentinel value used to represent "None" selection in Select components */
export const NONE_SENTINEL = "__none__";

/**
 * Evaluate x-hidden-when conditions against current form values.
 * Returns true if the field should be hidden.
 *
 * Each condition maps a sibling field name to values that trigger hiding.
 * The field is hidden if ANY condition matches (OR semantics).
 */
export function isFieldHiddenByCondition(
  conditions: Record<string, string[]>,
  formValues: Record<string, unknown>,
): boolean {
  return Object.entries(conditions).some(([field, values]) =>
    values.includes(String(formValues[field] ?? "")),
  );
}

// =============================================================================
// Multi-Type Editor Utilities
// =============================================================================

import type { KeyValuePair } from "./KeyValueEditor";
import type { EditorType } from "@checkstack/common";

// Re-export for local consumers
export type { EditorType } from "@checkstack/common";

/** Where the `}}` of an expression stands: not inside a quoted string of it. */
function templateEnd({ text, from }: { text: string; from: number }): number {
  let quote: string | undefined;
  for (let index = from; index < text.length; index++) {
    const char = text[index];
    if (quote !== undefined) {
      if (char === "\\") index++;
      else if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "}" && text[index + 1] === "}") return index;
  }
  // A quote without its end is a mistake in the template; keep the rest readable.
  return text.indexOf("}}", from);
}

/** A text cut into its `{{ ... }}` expressions and what stands between them. */
function templateSegments(text: string): Array<{ template: boolean; text: string }> {
  const segments: Array<{ template: boolean; text: string }> = [];
  let index = 0;
  // A linear scan, no backtracking regex.
  while (index < text.length) {
    const open = text.indexOf("{{", index);
    const close = open === -1 ? -1 : templateEnd({ text, from: open + 2 });
    if (close === -1) break;
    if (open > index) segments.push({ template: false, text: text.slice(index, open) });
    segments.push({ template: true, text: text.slice(open, close + 2) });
    index = close + 2;
  }
  if (index < text.length) segments.push({ template: false, text: text.slice(index) });
  return segments;
}

/**
 * The filter that encodes a value when the template is filled in: only then is
 * it known whether it holds a `&`. The editor adds and hides it.
 */
const URL_ENCODE = " | urlencode";
/** The same filter as a person may have typed it. */
const TYPED_URL_ENCODE = /\|\s*urlencode$/;

function encodeTemplate(template: string): string {
  const body = template.slice(2, -2);
  const expression = body.trim();
  if (expression === "" || TYPED_URL_ENCODE.test(expression)) return template;
  const start = body.indexOf(expression);
  // A pipe binds tighter than `a ? b : c`.
  const piped = expression.includes("?") ? `(${expression})` : expression;
  return `{{${body.slice(0, start)}${piped}${URL_ENCODE}${body.slice(start + expression.length)}}}`;
}

function decodeTemplate(template: string): string {
  const body = template.slice(2, -2);
  const expression = body.trimEnd();
  if (!expression.endsWith(URL_ENCODE)) return template;
  const own = expression.slice(0, -URL_ENCODE.length);
  const start = own.length - own.trimStart().length;
  const piped = own.slice(start);
  const wrapped = piped.startsWith("(") && piped.endsWith(")") && piped.includes("?");
  return `{{${own.slice(0, start)}${wrapped ? piped.slice(1, -1) : piped}${body.slice(expression.length)}}}`;
}

const encodeFormPart = (text: string): string =>
  templateSegments(text)
    .map((part) => (part.template ? encodeTemplate(part.text) : encodeURIComponent(part.text)))
    .join("");

/** The text of a form-data part, or undefined when it is not URL-encoded. */
function decodeFormPart(encoded: string): string | undefined {
  try {
    return templateSegments(encoded)
      .map((part) =>
        part.template
          ? decodeTemplate(part.text)
          : decodeURIComponent(part.text.replaceAll("+", " ")),
      )
      .join("");
  } catch {
    return undefined;
  }
}

/** Split at a separator, but never inside a `{{ ... }}` expression. */
function splitOutsideTemplates(text: string, separator: string): string[] {
  const parts = [""];
  for (const segment of templateSegments(text)) {
    const [first = "", ...rest] = segment.template
      ? [segment.text]
      : segment.text.split(separator);
    parts[parts.length - 1] += first;
    parts.push(...rest);
  }
  return parts;
}

/**
 * Serialize key-value pairs to URL-encoded string format.
 * Example: [{ key: "a", value: "1" }] -> "a=1". A `{{ template }}` stays one,
 * and its value is encoded when it is filled in.
 */
export function serializeFormData(pairs: KeyValuePair[]): string {
  const filtered = pairs.filter((p) => p.key.trim() !== "");
  if (filtered.length === 0) return "";
  return filtered.map((p) => `${encodeFormPart(p.key)}=${encodeFormPart(p.value)}`).join("&");
}

/**
 * Parse URL-encoded string to key-value pairs.
 * Example: "a=1&b=2" -> [{ key: "a", value: "1" }, { key: "b", value: "2" }].
 * A part that is not URL-encoded ("100%") is taken as it stands.
 */
export function parseFormData(str: string): KeyValuePair[] {
  if (!str || str.trim() === "") return [];

  return splitOutsideTemplates(str, "&").map((pair) => {
    const [key = "", ...valueParts] = splitOutsideTemplates(pair, "=");
    const value = valueParts.join("=");
    return { key: decodeFormPart(key) ?? key, value: decodeFormPart(value) ?? value };
  });
}

/**
 * Detect the most likely editor type from a string value.
 * Used to auto-select the initial editor type when loading existing data.
 */
/**
 * Whether a body is JSON once its `{{ ... }}` template expressions are filled
 * in. The documented webhook body `{ "title": {{ x | json }} }` is not valid
 * JSON as stored, so a plain `JSON.parse` reopened every templated JSON body
 * as "Plain text". Each expression is replaced with `0`, which is valid both
 * bare (a value) and inside quotes (part of a string).
 */
function isJsonWithTemplates(text: string): boolean {
  const filled = fillTemplateExpressions(text);
  try {
    JSON.parse(filled);
    return true;
  } catch {
    return false;
  }
}

/** Replace each `{{ ... }}` with `0`. */
function fillTemplateExpressions(text: string): string {
  return templateSegments(text)
    .map((part) => (part.template ? "0" : part.text))
    .join("");
}

export function detectEditorType(
  value: string | undefined,
  availableTypes: EditorType[],
): EditorType {
  // If no value, prefer "none" if available, otherwise first type
  if (!value || value.trim() === "") {
    if (availableTypes.includes("none")) return "none";
    return availableTypes[0] ?? "raw";
  }

  // Try to detect JSON
  if (availableTypes.includes("json")) {
    const trimmed = value.trim();
    const jsonShaped =
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"));
    if (jsonShaped && isJsonWithTemplates(trimmed)) return "json";
  }

  // Try to detect formdata (URL-encoded key=value pairs)
  // Simple heuristic: contains = and optionally &, no newlines
  if (
    availableTypes.includes("formdata") &&
    value.includes("=") &&
    !value.includes("\n")
  ) {
    const looksLikeFormData = splitOutsideTemplates(value, "&").every(
      (part) =>
        splitOutsideTemplates(part, "=").length > 1 && decodeFormPart(part) !== undefined,
    );
    if (looksLikeFormData) {
      return "formdata";
    }
  }

  // Default to raw if available
  if (availableTypes.includes("raw")) return "raw";

  // Fallback to first available type
  return availableTypes[0] ?? "raw";
}

/**
 * Human-readable labels for editor types
 */
export const EDITOR_TYPE_LABELS: Record<EditorType, string> = {
  none: "None",
  raw: "Plain text",
  json: "JSON",
  yaml: "YAML",
  xml: "XML",
  markdown: "Markdown",
  formdata: "Form data",
  javascript: "JavaScript",
  typescript: "TypeScript",
  shell: "Shell",
};

/**
 * The label a form renders for a field: the schema's `title` (zod
 * `.meta({ title })`) when set, else the property key with its first letter
 * capitalized. Single source for DynamicForm, nested object fields and the
 * required-field validation messages, so they always agree.
 */
export function fieldLabel({
  key,
  propSchema,
}: {
  key: string;
  propSchema?: { title?: string };
}): string {
  const title = propSchema?.title?.trim();
  if (title) return title;
  return humanizeKey(key);
}

/**
 * Whether a form should mark a field as required. JSON Schema (from zod) lists
 * a field with a `.default()` as required - its OUTPUT always has it - but the
 * operator never has to fill it in, so showing `*` there is noise.
 */
export function isFieldRequired({
  key,
  required,
  propSchema,
}: {
  key: string;
  required: ReadonlyArray<string> | undefined;
  propSchema: { default?: unknown } | undefined;
}): boolean {
  return (required?.includes(key) ?? false) && propSchema?.default === undefined;
}

/** Words that read as acronyms in a label (`baseUrl` -> "Base URL"). */
const LABEL_ACRONYMS: Record<string, string> = {
  id: "ID",
  ids: "IDs",
  url: "URL",
  urls: "URLs",
  uri: "URI",
  api: "API",
  jql: "JQL",
  http: "HTTP",
  https: "HTTPS",
  json: "JSON",
  ai: "AI",
  ip: "IP",
  dns: "DNS",
  tls: "TLS",
  ssl: "SSL",
  sql: "SQL",
  ssh: "SSH",
  cpu: "CPU",
  oid: "OID",
  snmp: "SNMP",
  sip: "SIP",
  rtp: "RTP",
  sdp: "SDP",
  udp: "UDP",
  tcp: "TCP",
  smtp: "SMTP",
  ldap: "LDAP",
  oauth: "OAuth",
  mcp: "MCP",
  uuid: "UUID",
  ntp: "NTP",
  sms: "SMS",
  tts: "TTS",
  stt: "STT",
  pdf: "PDF",
  csv: "CSV",
  xml: "XML",
  html: "HTML",
  css: "CSS",
  rpc: "RPC",
  grpc: "gRPC",
  cidr: "CIDR",
  mfa: "MFA",
  sso: "SSO",
  saml: "SAML",
  oidc: "OIDC",
  jwt: "JWT",
  tcpip: "TCP/IP",
};

/**
 * Turn a property key into a readable sentence-case label:
 * `connectionId` -> "Connection ID", `dedupe_open_for_system` -> "Dedupe open
 * for system", `maxResults` -> "Max results". Used whenever a schema field
 * declares no `title`, so no form shows a raw key.
 */
export function humanizeKey(key: string): string {
  const words = key
    .replaceAll(/[_-]+/g, " ")
    // camelCase / PascalCase boundaries, keeping acronym runs together
    .replaceAll(/([a-z\d])([A-Z])/g, "$1 $2")
    // A space between an acronym run and the next word ("HTTPServer" ->
    // "HTTP Server"); lookarounds instead of `([A-Z]+)([A-Z][a-z])`, which
    // rescans a long capital run from every start (quadratic).
    .replaceAll(/(?<=[A-Z])(?=[A-Z][a-z])/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return key;
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      const acronym = LABEL_ACRONYMS[lower];
      if (acronym) return acronym;
      return index === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(" ");
}

/**
 * Singular form of a plural field label, for array rows ("Namespaces" ->
 * "Namespace", "Entries" -> "Entry", "Addresses" -> "Address"). Labels that
 * are already singular are returned unchanged. Only the last word changes.
 */
export function singularizeLabel(label: string): string {
  const trimmed = label.trim();
  const split = trimmed.lastIndexOf(" ") + 1;
  const head = trimmed.slice(0, split);
  const word = trimmed.slice(split);
  if (!/^[A-Za-z]+$/.test(word)) return trimmed;
  const lower = word.toLowerCase();
  const keep = new Set(["status", "address", "access", "alias", "bias", "series", "news"]);
  if (keep.has(lower)) return trimmed;
  let singular = word;
  if (/ies$/i.test(word) && word.length > 3) singular = `${word.slice(0, -3)}y`;
  else if (/(sses|xes|zes|ches|shes)$/i.test(word)) singular = word.slice(0, -2);
  else if (/s$/i.test(word) && !/ss$/i.test(word) && word.length > 1) {
    singular = word.slice(0, -1);
  }
  return `${head}${singular}`;
}

/**
 * Placeholder of a select ("Select authentication protocol"): the label is
 * lower-cased mid-sentence unless it contains another capital (an acronym, a proper noun or an
 * unhumanized key) ("SNMP version", "OAuth client").
 */
export function selectPlaceholder(label: string): string {
  const trimmed = label.trim();
  if (trimmed.length === 0) return "Select an option";
  const first = trimmed.charAt(0);
  const keepCase = /[A-Z]/.test(trimmed.slice(1));
  const text = keepCase ? trimmed : `${first.toLowerCase()}${trimmed.slice(1)}`;
  return `Select ${text}`;
}
