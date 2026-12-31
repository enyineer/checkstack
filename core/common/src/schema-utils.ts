import { z } from "zod";
import { getConfigMeta, type ConfigMeta } from "./zod-config";

/** Field system hints copied verbatim onto the JSON Schema node (see field.ts). */
const FIELD_HINT_KEYS = [
  "x-section",
  "x-time-zone",
  "x-advanced",
  "x-order",
  "x-placeholder",
  "x-messages",
  "x-width",
  "x-enum-labels",
  "x-enum-style",
  "x-unit",
  "x-multiline",
  "x-duration",
  "x-secret-reference",
  "x-key-value",
  "x-resource",
  "x-field-kind",
  "x-field-options",
  "x-sections",
  "x-registry-config",
] as const satisfies ReadonlyArray<keyof ConfigMeta>;

/**
 * Copy a field's config-registry metadata (`x-secret`, `x-options-resolver`,
 * ...) onto its JSON-schema node. Applied to object properties AND to
 * primitive array items, so `z.array(configString({ "x-options-resolver": ... }))`
 * renders each item as a picker.
 */
function applyConfigMeta(
  zodField: z.ZodTypeAny,
  jsonField: Record<string, unknown>,
): void {
  const meta = getConfigMeta(zodField);
  if (meta) {
    // Field system hints: plain data, copied when set (never `false`).
    for (const key of FIELD_HINT_KEYS) {
      const value = meta[key];
      if (value !== undefined && value !== false) jsonField[key] = value;
    }
    if (meta["x-secret"]) jsonField["x-secret"] = true;
    if (meta["x-color"]) jsonField["x-color"] = true;
    if (meta["x-hidden"]) jsonField["x-hidden"] = true;
    if (meta["x-editor-types"]) {
      jsonField["x-editor-types"] = meta["x-editor-types"];
    }
    if (meta["x-script-testable"]) {
      jsonField["x-script-testable"] = true;
    }
    if (meta["x-secret-env"]) {
      jsonField["x-secret-env"] = true;
    }
    if (meta["x-templatable"]) {
      jsonField["x-templatable"] = true;
    }
    if (meta["x-destination"]) {
      jsonField["x-destination"] = true;
    }
    if (meta["x-help"]) {
      jsonField["x-help"] = meta["x-help"];
    }
    if (meta["x-hidden-when"]) {
      jsonField["x-hidden-when"] = meta["x-hidden-when"];
    }
    if (meta["x-options-resolver"]) {
      jsonField["x-options-resolver"] = meta["x-options-resolver"];
      if (meta["x-depends-on"])
        jsonField["x-depends-on"] = meta["x-depends-on"];
      if (meta["x-searchable"]) jsonField["x-searchable"] = true;
      if (meta["x-options-style"])
        jsonField["x-options-style"] = meta["x-options-style"];
    }
  }
}

/** The keywords that say what a value looks like. */
const SHAPE_KEYS = ["type", "enum", "const", "anyOf", "oneOf", "allOf", "$ref"];

/**
 * The result of a `.transform()` has no JSON Schema, so a form field that tidies
 * its value would lose its type and could not be drawn. A person fills in the
 * value BEFORE the transform: describe that one.
 */
function describeWhatIsTyped(
  pipe: z.ZodPipe,
  jsonSchema: Record<string, unknown>,
): void {
  const isFormField = getConfigMeta(pipe) !== undefined || "title" in jsonSchema;
  if (!isFormField) return;
  if (SHAPE_KEYS.some((key) => key in jsonSchema)) return;
  let typed: z.ZodTypeAny = pipe;
  while (typed instanceof z.ZodPipe && typed.out instanceof z.ZodTransform) {
    typed = typed.in as z.ZodTypeAny;
  }
  if (typed === pipe) return;
  const { $schema: _, ...shape } = z.toJSONSchema(typed, {
    unrepresentable: "any",
  }) as Record<string, unknown>;
  for (const [key, value] of Object.entries(shape)) jsonSchema[key] ??= value;
}

/** Apply a schema's own hints and its children's to one JSON Schema node. */
function annotate(zodSchema: z.ZodTypeAny, jsonNode: unknown): void {
  if (typeof jsonNode !== "object" || jsonNode === null) return;
  const node = jsonNode as Record<string, unknown>;
  applyConfigMeta(zodSchema, node);
  addSchemaMetadata(zodSchema, node);
}

/**
 * Adds x-secret, x-color, x-options-resolver, x-depends-on, x-searchable, and x-hidden
 * metadata to JSON Schema based on registry metadata.
 * This is used internally by toJsonSchema.
 * Recursively processes every container (objects, arrays, unions, records, ...).
 */
function addSchemaMetadata(
  zodSchema: z.ZodTypeAny,
  jsonSchema: Record<string, unknown>,
): void {
  // Handle arrays - recurse into items
  if (zodSchema instanceof z.ZodArray) {
    const itemsSchema = (zodSchema as z.ZodArray<z.ZodTypeAny>).element;
    const jsonItems = jsonSchema.items as Record<string, unknown> | undefined;
    if (jsonItems) {
      applyConfigMeta(itemsSchema, jsonItems);
      addSchemaMetadata(itemsSchema, jsonItems);
    }
    return;
  }

  // Handle optional - unwrap and recurse
  if (zodSchema instanceof z.ZodOptional) {
    const innerSchema = zodSchema.unwrap() as z.ZodTypeAny;
    addSchemaMetadata(innerSchema, jsonSchema);
    return;
  }

  // Handle default / prefault - unwrap and recurse
  if (zodSchema instanceof z.ZodDefault || zodSchema instanceof z.ZodPrefault) {
    const innerSchema = zodSchema.def.innerType as z.ZodTypeAny;
    addSchemaMetadata(innerSchema, jsonSchema);
    return;
  }

  // Handle a pipe (`z.preprocess(fn, inner)`, `.pipe(...)`): the JSON Schema
  // describes the side that carries a shape, so its field hints must be read
  // from there too, or a field under a preprocess loses every `x-*` hint.
  if (zodSchema instanceof z.ZodPipe) {
    describeWhatIsTyped(zodSchema, jsonSchema);
    for (const side of [zodSchema.in, zodSchema.out] as z.ZodTypeAny[]) {
      if (side instanceof z.ZodTransform) continue;
      applyConfigMeta(side, jsonSchema);
      addSchemaMetadata(side, jsonSchema);
    }
    return;
  }

  // Handle nullable - the inner schema is the non-null `anyOf` branch
  if (zodSchema instanceof z.ZodNullable) {
    const innerSchema = zodSchema.unwrap() as z.ZodTypeAny;
    const branches = jsonSchema.anyOf as Record<string, unknown>[] | undefined;
    addSchemaMetadata(innerSchema, branches?.[0] ?? jsonSchema);
    return;
  }

  if (zodSchema instanceof z.ZodReadonly || zodSchema instanceof z.ZodCatch) {
    addSchemaMetadata(zodSchema.def.innerType as z.ZodTypeAny, jsonSchema);
    return;
  }

  // A field hint inside a union, record or tuple must reach the form too: a
  // `secret()` in a union branch would otherwise render as a plain text input.
  if (zodSchema instanceof z.ZodUnion) {
    const branches = (jsonSchema.oneOf ?? jsonSchema.anyOf) as
      | Record<string, unknown>[]
      | undefined;
    for (const [index, option] of (
      zodSchema.options as z.ZodTypeAny[]
    ).entries()) {
      annotate(option, branches?.[index]);
    }
    return;
  }

  // Two object sides are merged into ONE JSON Schema object.
  if (zodSchema instanceof z.ZodIntersection) {
    const parts = jsonSchema.allOf as Record<string, unknown>[] | undefined;
    annotate(zodSchema.def.left as z.ZodTypeAny, parts?.[0] ?? jsonSchema);
    annotate(zodSchema.def.right as z.ZodTypeAny, parts?.[1] ?? jsonSchema);
    return;
  }

  if (zodSchema instanceof z.ZodRecord) {
    annotate(
      zodSchema.def.valueType as z.ZodTypeAny,
      jsonSchema.additionalProperties,
    );
    return;
  }

  if (zodSchema instanceof z.ZodTuple) {
    const items = jsonSchema.prefixItems as
      | Record<string, unknown>[]
      | undefined;
    for (const [index, item] of (
      zodSchema.def.items as z.ZodTypeAny[]
    ).entries()) {
      annotate(item, items?.[index]);
    }
    return;
  }

  // Type guard to check if this is an object schema
  if (!("shape" in zodSchema)) return;

  const objectSchema = zodSchema as z.ZodObject<z.ZodRawShape>;
  const properties = jsonSchema.properties as
    | Record<string, Record<string, unknown>>
    | undefined;

  if (!properties) return;

  for (const [key, fieldSchema] of Object.entries(objectSchema.shape)) {
    const zodField = fieldSchema as z.ZodTypeAny;
    const jsonField = properties[key];

    if (!jsonField) continue;

    applyConfigMeta(zodField, jsonField);

    // Recurse into nested objects and arrays
    addSchemaMetadata(zodField, jsonField);
  }
}

/**
 * Converts a Zod schema to JSON Schema with automatic registry metadata.
 * Uses Zod v4's native toJSONSchema() method.
 *
 * The registry metadata enables DynamicForm to automatically render
 * specialized input fields (password for secrets, color picker for colors,
 * dropdowns for optionsResolver fields, hidden for auto-populated fields).
 */
export function toJsonSchema(
  zodSchema: z.ZodTypeAny,
  { io = "output" }: { io?: "input" | "output" } = {},
): Record<string, unknown> {
  // Use Zod's native JSON Schema conversion.
  //
  // Zod v4 throws "Date cannot be represented in JSON Schema" for `z.date()`
  // by default (`unrepresentable: "throw"`). Many platform contracts carry
  // date fields (timestamps), and this converter is the substrate for the
  // OpenAPI generator AND the AI tool projection - so a single date field
  // would crash the whole AI chat (every turn projects the full tool list)
  // and break OpenAPI. Dates serialize as ISO strings over the wire, so we
  // represent them as `{ type: "string", format: "date-time" }` and let any
  // other unrepresentable type degrade to `{}` (any) rather than throw.
  const jsonSchema = z.toJSONSchema(zodSchema, {
    io,
    unrepresentable: "any",
    override: (ctx) => {
      if (ctx.zodSchema instanceof z.ZodDate) {
        ctx.jsonSchema.type = "string";
        ctx.jsonSchema.format = "date-time";
      }
    },
  }) as Record<string, unknown>;
  // Root-level hints (a form's `x-sections`) live on the schema itself.
  const rootMeta = getConfigMeta(zodSchema);
  if (rootMeta?.["x-sections"]) jsonSchema["x-sections"] = rootMeta["x-sections"];
  addSchemaMetadata(zodSchema, jsonSchema);
  return jsonSchema;
}

/**
 * JSON Schema for a schema that describes what a CALLER SENDS (a tool's or
 * procedure's input), in zod's INPUT mode. Output mode lists every field that
 * has a `.default()` under `required` (the parsed value always has it), so a
 * strict client that validates arguments against the advertised schema would
 * reject a call that omits a defaulted field the server would happily fill in.
 * Input mode leaves defaulted and optional fields out of `required`.
 *
 * Use this for every request-side schema handed to a model or MCP client; use
 * {@link toJsonSchema} (output mode) for response schemas.
 */
export function toInputJsonSchema(
  zodSchema: z.ZodTypeAny,
): Record<string, unknown> {
  return toJsonSchema(zodSchema, { io: "input" });
}
