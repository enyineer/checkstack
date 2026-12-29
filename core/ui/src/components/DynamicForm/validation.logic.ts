import { z } from "zod";

import type { JsonSchema, JsonSchemaProperty } from "./types";
import { objectNode, secretAtPath } from "./storedSecrets.logic";
import { isJsonRecord, jsonRecordProblem, storedPathsBelow } from "./jsonRecord.logic";
import { fieldLabel, isValueEmpty, isFieldHiddenByCondition } from "./utils";
import { emptyFieldMessage, listItemNoun, problemFromIssue } from "./fieldMessages.logic";

/**
 * A map from a field path to a human-readable validation message. The path
 * is dot-joined (e.g. `spendCap.tokenBudget`) so it lines up with the keys
 * DynamicForm renders for nested object fields. The top-level segment is
 * always the form field DynamicForm shows; nested segments identify the
 * offending sub-field for the message text.
 */
export type FieldErrorMap = Record<string, string>;

/**
 * Zod schema for a single zod issue as it crosses the oRPC boundary. The
 * backend attaches the original `ZodError.issues` array to the
 * `ORPCError.data` payload; oRPC serializes it to JSON and the client
 * deserializes it, so we re-parse it here rather than trusting its shape.
 * Only the fields we actually consume are required; the rest say what kind of
 * problem it is, so the form words it itself (`problemFromIssue`).
 */
const serverZodIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
  code: z.string().optional(),
  origin: z.string().optional(),
  format: z.string().optional(),
  expected: z.string().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
});

/**
 * Zod schema for the structured validation payload the backend places on
 * `ORPCError.data` for connection-config validation failures. `code`
 * discriminates this payload from any other structured error data so we
 * never mis-map an unrelated error onto form fields.
 */
export const serverValidationDataSchema = z.object({
  code: z.literal("CONFIG_VALIDATION"),
  issues: z.array(serverZodIssueSchema),
});

export type ServerValidationData = z.infer<typeof serverValidationDataSchema>;

/**
 * Parse an unknown error payload (typically `error.data` from an oRPC
 * `ORPCError`) into the structured connection-config validation shape.
 * Returns `undefined` when the payload is not structured config-validation
 * data, signaling the caller to fall back to a toast/banner.
 */
export function parseServerValidationData(
  data: unknown,
): ServerValidationData | undefined {
  const result = serverValidationDataSchema.safeParse(data);
  return result.success ? result.data : undefined;
}

/**
 * Map a structured server validation payload onto DynamicForm field paths.
 *
 * Each zod issue's `path` is joined with dots to form a field path. Only
 * issues whose first path segment names a property that actually exists in
 * the rendered schema are considered "mappable"; everything else (empty
 * paths, unknown roots) is reported back as `unmapped` so the caller can
 * surface it via the existing toast/banner instead of silently dropping it.
 *
 * When multiple issues target the same path, the first one wins (zod emits
 * the most specific issue first for a given location).
 */
export function deriveServerFieldErrors({
  issues,
  schema,
}: {
  issues: ServerValidationData["issues"];
  schema: JsonSchema;
}): { mapped: FieldErrorMap; unmapped: string[] } {
  const mapped: FieldErrorMap = {};
  const unmapped: string[] = [];
  const properties = schema.properties ?? {};

  for (const issue of issues) {
    const root = issue.path[0];
    const rootKey = typeof root === "string" ? root : undefined;

    if (rootKey === undefined || !(rootKey in properties)) {
      unmapped.push(issue.message);
      continue;
    }

    const fieldPath = issue.path.map(String).join(".");

    if (mapped[fieldPath] === undefined) {
      mapped[fieldPath] = problemFromIssue({ schema, path: fieldPath, issue }).message;
    }
  }

  return { mapped, unmapped };
}

/**
 * Compute client-side validation problems from the JSON schema and the
 * current form values. Mirrors the validity computation DynamicForm already
 * does for `onValidChange`, but returns a per-field message map instead of a
 * single boolean so the offending fields can be flagged inline. The form is
 * considered valid exactly when this map is empty, so the same call drives
 * both the inline errors and the `onValidChange` boolean.
 *
 * At minimum this flags empty REQUIRED fields (reusing {@link isValueEmpty}
 * so the notion of "empty" stays in lock-step). Hidden and
 * conditionally-hidden required fields are skipped because the user cannot
 * fill them. Optional empty fields never produce an error.
 *
 * `keepExistingSecretFields` lists `x-secret` field keys whose value is
 * already stored server-side (edit mode). A blank input on such a field
 * means "keep the existing secret" - the redacted preview never returns the
 * value, so an empty input is expected and MUST count as valid rather than a
 * missing-required error. A blank `x-secret` field NOT in this set (create
 * mode, or a secret that was never set) is still treated as missing-required.
 */
export function deriveClientFieldErrors({
  schema,
  value,
  keepExistingSecretFields = [],
}: {
  schema: JsonSchema;
  value: Record<string, unknown>;
  keepExistingSecretFields?: readonly string[];
}): FieldErrorMap {
  const errors: FieldErrorMap = {};
  collectEmptyFields({
    schema,
    value,
    root: value,
    keepExisting: new Set(keepExistingSecretFields),
    prefix: "",
    errors,
  });
  collectJsonRecordProblems({
    schema,
    value,
    root: value,
    stored: keepExistingSecretFields,
    prefix: "",
    label: "",
    errors,
  });
  return errors;
}

/**
 * Records edited as JSON text (`JsonField`) hold what was typed: text that does
 * not parse, or JSON of the wrong shape. Neither may be saved.
 */
function collectJsonRecordProblems({
  schema,
  value,
  root,
  stored,
  prefix,
  label,
  errors,
}: {
  schema: JsonSchemaProperty;
  value: unknown;
  /** The whole form value: conditions name top-level fields. */
  root: Record<string, unknown>;
  stored: readonly string[];
  prefix: string;
  label: string;
  errors: FieldErrorMap;
}): void {
  if (value === undefined) return;
  if (prefix !== "" && isJsonRecord(schema)) {
    const problem = jsonRecordProblem({
      propSchema: schema,
      label,
      value,
      storedSecretPaths: storedPathsBelow({ path: prefix, stored }),
    });
    if (problem !== undefined) errors[prefix] ??= problem;
    return;
  }
  if (typeof value !== "object" || value === null) return;
  if (schema["x-field-kind"] !== undefined) return;
  const below = { root, stored, errors };
  const at = (key: string) => (prefix === "" ? key : `${prefix}.${key}`);
  if (Array.isArray(value)) {
    if (!schema.items) return;
    const noun = listItemNoun({ label, propSchema: schema });
    for (const [index, item] of value.entries()) {
      collectJsonRecordProblems({
        ...below,
        schema: schema.items,
        value: item,
        prefix: at(String(index)),
        label: `${noun} ${index + 1}`,
      });
    }
    return;
  }
  const entries: Readonly<Record<string, unknown>> = { ...value };
  for (const [key, child] of Object.entries(objectNode(schema, value)?.properties ?? {})) {
    if (child["x-hidden"]) continue;
    // Only a top-level field is hidden by a condition; the form draws the others.
    const hiddenWhen = prefix === "" ? child["x-hidden-when"] : undefined;
    if (hiddenWhen && isFieldHiddenByCondition(hiddenWhen, root)) continue;
    collectJsonRecordProblems({
      ...below,
      schema: child,
      value: entries[key],
      prefix: at(key),
      label: fieldLabel({ key, propSchema: child }),
    });
  }
}

/** Walk the required fields of an object, and of the required objects inside it. */
function collectEmptyFields({
  schema,
  value,
  root,
  keepExisting,
  prefix,
  errors,
}: {
  schema: Pick<JsonSchema, "properties" | "required">;
  value: Record<string, unknown>;
  /** The whole form value: conditions name top-level fields. */
  root: Record<string, unknown>;
  keepExisting: ReadonlySet<string>;
  prefix: string;
  errors: FieldErrorMap;
}): void {
  const properties = schema.properties ?? {};
  // In the order the form shows them.
  const required = new Set(schema.required);
  for (const [key, propSchema] of Object.entries(properties)) {
    if (!required.has(key)) continue;
    const path = `${prefix}${key}`;

    // Hidden fields are auto-populated; the user cannot act on them.
    if (propSchema["x-hidden"]) continue;

    // A field with a default is filled in by the schema when left empty.
    if (propSchema.default !== undefined) continue;

    const hiddenWhen = propSchema["x-hidden-when"];
    if (hiddenWhen && isFieldHiddenByCondition(hiddenWhen, root)) continue;

    // A fixed key is filled in by the form, never by the person.
    if (propSchema.const !== undefined) continue;

    // Name the empty field INSIDE a group, so the message stands at it.
    if (propSchema.type === "object" && propSchema.properties && !propSchema["x-field-kind"]) {
      const nested = value[key];
      collectEmptyFields({
        schema: propSchema,
        value:
          typeof nested === "object" && nested !== null && !Array.isArray(nested)
            ? (nested as Record<string, unknown>)
            : {},
        root,
        keepExisting,
        prefix: `${path}.`,
        errors,
      });
      continue;
    }

    if (!isValueEmpty(value[key], propSchema)) continue;

    // A blank secret that already has a stored value is "keep existing",
    // not missing-required.
    if (propSchema["x-secret"] === true && keepExisting.has(path)) continue;

    errors[path] = emptyFieldMessage({ label: fieldLabel({ key, propSchema }), propSchema });
  }
}

/**
 * Leave blank stored secrets out of a config before submit. The update path
 * treats an absent secret as "keep the stored value", at any depth. CREATE mode
 * passes an empty `keepExistingSecretFields`, so nothing is stripped there. A
 * list item or record entry stays (blank), because its place matters.
 */
export function omitKeepExistingSecrets({
  schema,
  value,
  keepExistingSecretFields,
}: {
  schema: JsonSchema;
  value: Record<string, unknown>;
  keepExistingSecretFields: readonly string[];
}): Record<string, unknown> {
  const omit = (node: unknown, segments: string[]): unknown => {
    const [segment, ...rest] = segments;
    if (segment === undefined) return node;
    if (Array.isArray(node)) {
      return rest.length === 0
        ? node
        : node.map((item, index) =>
            String(index) === segment ? omit(item, rest) : item,
          );
    }
    if (typeof node !== "object" || node === null) return node;
    const record = node as Record<string, unknown>;
    if (!(segment in record)) return node;
    if (rest.length > 0) {
      return { ...record, [segment]: omit(record[segment], rest) };
    }
    const current = record[segment];
    if (current !== undefined && current !== null && current !== "") return node;
    const { [segment]: _blank, ...others } = record;
    return others;
  };
  let result: unknown = value;
  for (const path of keepExistingSecretFields) {
    if (secretAtPath({ schema, value, path }) !== "field") continue;
    result = omit(result, path.split("."));
  }
  return result as Record<string, unknown>;
}

/**
 * List the top-level `x-secret` field keys declared in a schema. The owning
 * page uses this in EDIT mode to mark every secret field as keep-existing
 * (their stored values are redacted out of the loaded preview, so a blank
 * input must mean "keep existing" rather than "clear"). CREATE mode passes
 * an empty list so blank secrets stay genuinely required.
 */
export function listSecretFieldKeys(schema: JsonSchema): string[] {
  const properties = schema.properties;
  if (!properties) return [];
  return Object.entries(properties)
    .filter(([, propSchema]) => propSchema["x-secret"] === true)
    .map(([key]) => key);
}


