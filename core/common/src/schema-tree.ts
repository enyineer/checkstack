/**
 * Pure helpers over JSON Schema (2020-12 as emitted by zod's `toJSONSchema`):
 * a presentation tree for the schema viewer and an example-payload generator.
 * React-free so the backend (MCP tools) and the frontend share one reading of
 * a schema, and so both are unit-testable.
 */
import { z } from "zod";

/** The JSON Schema keywords the viewer and the example generator understand. */
export interface JsonSchema {
  [keyword: string]: unknown;
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  prefixItems?: JsonSchema[];
  additionalProperties?: JsonSchema | boolean;
  propertyNames?: JsonSchema;
  enum?: unknown[];
  const?: unknown;
  format?: string;
  description?: string;
  title?: string;
  default?: unknown;
  example?: unknown;
  examples?: unknown[];
  deprecated?: boolean;
  readOnly?: boolean;
  $ref?: string;
  $defs?: Record<string, JsonSchema>;
  definitions?: Record<string, JsonSchema>;
  oneOf?: JsonSchema[];
  anyOf?: JsonSchema[];
  allOf?: JsonSchema[];
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  minProperties?: number;
  maxProperties?: number;
}

const JsonSchemaRecord = z.record(z.string(), z.unknown());

/**
 * Narrow an untrusted value (an RPC payload) to a {@link JsonSchema}. The
 * keywords are all optional, so any JSON object is a (possibly empty) schema;
 * a non-object becomes the empty schema, which reads as "any".
 */
export function parseJsonSchema(value: unknown): JsonSchema {
  const parsed = JsonSchemaRecord.safeParse(value);
  return parsed.success ? (parsed.data as JsonSchema) : {};
}

// =============================================================================
// $ref resolution
// =============================================================================

const MAX_DEPTH = 24;

/** `#` (the root) or `#/$defs/<name>` (or `#/definitions/<name>`). */
function resolveRef({
  ref,
  root,
}: {
  ref: string;
  root: JsonSchema;
}): { name: string; schema: JsonSchema } | undefined {
  if (ref === "#") return { name: root.title ?? "(root)", schema: root };
  const match = /^#\/(\$defs|definitions)\/(.+)$/.exec(ref);
  if (!match) return undefined;
  const name = match[2] ?? ref;
  const table = match[1] === "$defs" ? root.$defs : root.definitions;
  const schema = table?.[name];
  return schema ? { name, schema } : undefined;
}

/** A readable name for `__schema0`-style generated definition names. */
function displayRefName(name: string): string {
  return /^__schema\d+$/.test(name) ? "recursive" : name;
}

// =============================================================================
// Schema tree (what the viewer renders)
// =============================================================================

export type SchemaNodeKind =
  | "object"
  | "array"
  | "record"
  | "union"
  | "enum"
  | "const"
  | "primitive"
  | "any"
  | "ref";

export interface SchemaProperty {
  name: string;
  required: boolean;
  node: SchemaNode;
}

export interface SchemaVariant {
  /** Short label: the discriminator value (`type = "x"`) or the type label. */
  label: string;
  node: SchemaNode;
}

export interface SchemaNode {
  kind: SchemaNodeKind;
  /** The type chip: `string`, `integer`, `object`, `Array<object>`, `Record<string, unknown>`. */
  typeLabel: string;
  description?: string;
  /** The value may be `null` (the `null` branch was folded in). */
  nullable: boolean;
  deprecated: boolean;
  readOnly: boolean;
  /** Human constraints: `min 1`, `length 1..200`, `format uuid`, `1..10 items`. */
  constraints: string[];
  hasDefault: boolean;
  defaultValue?: unknown;
  example?: unknown;
  /** Object properties, in declaration order. */
  properties?: SchemaProperty[];
  /** Array element type. */
  items?: SchemaNode;
  /** Record value type, or the extra-keys type of an object with properties. */
  values?: SchemaNode;
  /** Union variants. */
  variants?: SchemaVariant[];
  /** Name of the property that tells discriminated-union variants apart. */
  discriminator?: string;
  enumValues?: unknown[];
  constValue?: unknown;
  /** Reference name for `ref` nodes (a recursive back-edge). */
  refName?: string;
  /**
   * Who contributes the field, from the `x-added-by` keyword (for example the
   * plugin that adds an extension namespace to another plugin's kind).
   */
  addedBy?: string;
}

function baseNode({
  schema,
  kind,
  typeLabel,
}: {
  schema: JsonSchema;
  kind: SchemaNodeKind;
  typeLabel: string;
}): SchemaNode {
  const example = schema.example ?? schema.examples?.[0];
  return {
    kind,
    typeLabel,
    ...(schema.description ? { description: schema.description } : {}),
    nullable: false,
    deprecated: schema.deprecated === true,
    readOnly: schema.readOnly === true,
    constraints: [],
    hasDefault: "default" in schema,
    ...("default" in schema ? { defaultValue: schema.default } : {}),
    ...(example === undefined ? {} : { example }),
  };
}

function isNullSchema(schema: JsonSchema): boolean {
  return schema.type === "null" || (schema.const === null && "const" in schema);
}

function constraintsOf({ schema }: { schema: JsonSchema }): string[] {
  const out: string[] = [];
  if (schema.format) out.push(`format ${schema.format}`);
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum } = schema;
  if (minimum !== undefined && maximum !== undefined) {
    out.push(`${minimum}..${maximum}`);
  } else {
    if (minimum !== undefined) out.push(`min ${minimum}`);
    if (maximum !== undefined) out.push(`max ${maximum}`);
  }
  if (exclusiveMinimum !== undefined) out.push(`> ${exclusiveMinimum}`);
  if (exclusiveMaximum !== undefined) out.push(`< ${exclusiveMaximum}`);
  if (schema.multipleOf !== undefined) out.push(`multiple of ${schema.multipleOf}`);
  const { minLength, maxLength } = schema;
  if (minLength !== undefined && maxLength !== undefined) {
    out.push(`length ${minLength}..${maxLength}`);
  } else {
    if (minLength !== undefined) out.push(`min length ${minLength}`);
    if (maxLength !== undefined) out.push(`max length ${maxLength}`);
  }
  // A pattern next to a format is the format's own regex: noise.
  if (schema.pattern && !schema.format) {
    const shown =
      schema.pattern.length > 40
        ? `${schema.pattern.slice(0, 39)}…`
        : schema.pattern;
    out.push(`pattern ${shown}`);
  }
  const { minItems, maxItems } = schema;
  if (minItems !== undefined && maxItems !== undefined) {
    out.push(`${minItems}..${maxItems} items`);
  } else {
    if (minItems !== undefined) out.push(`min ${minItems} items`);
    if (maxItems !== undefined) out.push(`max ${maxItems} items`);
  }
  if (schema.uniqueItems) out.push("unique items");
  return out;
}

/** Merge an `allOf` of object-like schemas into one. */
function mergeAllOf({
  schema,
  root,
}: {
  schema: JsonSchema;
  root: JsonSchema;
}): JsonSchema {
  const merged: JsonSchema = { ...schema };
  delete merged.allOf;
  for (const part of schema.allOf ?? []) {
    const resolved = part.$ref
      ? (resolveRef({ ref: part.$ref, root })?.schema ?? part)
      : part;
    merged.properties = { ...merged.properties, ...resolved.properties };
    if (resolved.required) {
      merged.required = [...(merged.required ?? []), ...resolved.required];
    }
    for (const key of ["type", "description", "additionalProperties"] as const) {
      if (merged[key] === undefined && resolved[key] !== undefined) {
        (merged as Record<string, unknown>)[key] = resolved[key];
      }
    }
  }
  if (merged.properties && merged.type === undefined) merged.type = "object";
  return merged;
}

function discriminatorOf({ variants }: { variants: JsonSchema[] }): string | undefined {
  if (variants.length < 2) return undefined;
  const first = variants[0]?.properties;
  if (!first) return undefined;
  return Object.keys(first).find((key) =>
    variants.every((variant) => {
      const prop = variant.properties?.[key];
      return (
        prop !== undefined &&
        (prop.const !== undefined || (prop.enum?.length === 1))
      );
    }),
  );
}

function literal(value: unknown): string {
  return JSON.stringify(value);
}

function recordTypeLabel({ values }: { values: SchemaNode | "unknown" }): string {
  return `Record<string, ${values === "unknown" ? "unknown" : values.typeLabel}>`;
}

function nodeFor(params: {
  schema: JsonSchema;
  root: JsonSchema;
  stack: string[];
  depth: number;
}): SchemaNode {
  const node = nodeForUnannotated(params);
  const addedBy = params.schema["x-added-by"];
  return typeof addedBy === "string" ? { ...node, addedBy } : node;
}

function nodeForUnannotated({
  schema,
  root,
  stack,
  depth,
}: {
  schema: JsonSchema;
  root: JsonSchema;
  stack: string[];
  depth: number;
}): SchemaNode {
  if (depth > MAX_DEPTH) {
    return baseNode({ schema, kind: "any", typeLabel: "…" });
  }

  if (schema.$ref) {
    const resolved = resolveRef({ ref: schema.$ref, root });
    const name = displayRefName(resolved?.name ?? schema.$ref.split("/").pop() ?? schema.$ref);
    if (!resolved) {
      return { ...baseNode({ schema, kind: "any", typeLabel: name }), refName: name };
    }
    if (stack.includes(schema.$ref)) {
      return { ...baseNode({ schema, kind: "ref", typeLabel: name }), refName: name };
    }
    const inner = nodeFor({
      schema: resolved.schema,
      root,
      stack: [...stack, schema.$ref],
      depth: depth + 1,
    });
    return schema.description ? { ...inner, description: schema.description } : inner;
  }

  if (schema.allOf && schema.allOf.length > 0) {
    return nodeFor({ schema: mergeAllOf({ schema, root }), root, stack, depth });
  }

  const variantSchemas = schema.oneOf ?? schema.anyOf;
  if (variantSchemas && variantSchemas.length > 0) {
    const nonNull = variantSchemas.filter((v) => !isNullSchema(v));
    const nullable = nonNull.length !== variantSchemas.length;
    if (nonNull.length === 1 && nonNull[0]) {
      const inner = nodeFor({ schema: nonNull[0], root, stack, depth });
      return {
        ...inner,
        nullable: inner.nullable || nullable,
        ...(schema.description && !inner.description ? { description: schema.description } : {}),
        ...(inner.hasDefault || !("default" in schema)
          ? {}
          : { hasDefault: true, defaultValue: schema.default }),
      };
    }
    const resolvedVariants = nonNull.map((variant) =>
      variant.$ref ? (resolveRef({ ref: variant.$ref, root })?.schema ?? variant) : variant,
    );
    const discriminator = discriminatorOf({ variants: resolvedVariants });
    const variants: SchemaVariant[] = nonNull.map((variant, index) => {
      const node = nodeFor({ schema: variant, root, stack, depth: depth + 1 });
      const resolved = resolvedVariants[index];
      const tag = discriminator ? resolved?.properties?.[discriminator] : undefined;
      const tagValue = tag?.const ?? tag?.enum?.[0];
      return {
        label: tagValue === undefined ? node.typeLabel : `${discriminator} = ${literal(tagValue)}`,
        node,
      };
    });
    return {
      ...baseNode({ schema, kind: "union", typeLabel: discriminator ? "union (by " + discriminator + ")" : "union" }),
      nullable,
      variants,
      ...(discriminator ? { discriminator } : {}),
    };
  }

  // type: ["string", "null"] -> nullable string.
  if (Array.isArray(schema.type)) {
    const types = schema.type.filter((t) => t !== "null");
    const nullable = types.length !== schema.type.length;
    if (types.length === 1) {
      const inner = nodeFor({ schema: { ...schema, type: types[0] }, root, stack, depth });
      return { ...inner, nullable: inner.nullable || nullable };
    }
    return {
      ...baseNode({ schema, kind: "union", typeLabel: "union" }),
      nullable,
      variants: types.map((t) => ({
        label: t,
        node: nodeFor({ schema: { ...schema, type: t }, root, stack, depth: depth + 1 }),
      })),
    };
  }

  if (schema.const !== undefined) {
    return {
      ...baseNode({ schema, kind: "const", typeLabel: literal(schema.const) }),
      constValue: schema.const,
    };
  }

  if (schema.enum && schema.enum.length > 0) {
    const nullable = schema.enum.includes(null);
    const values = schema.enum.filter((v) => v !== null);
    return {
      ...baseNode({ schema, kind: "enum", typeLabel: "enum" }),
      nullable,
      enumValues: values,
      constraints: constraintsOf({ schema }),
    };
  }

  const isObject =
    schema.type === "object" ||
    schema.properties !== undefined ||
    (schema.type === undefined && schema.additionalProperties !== undefined);
  if (isObject) {
    const requiredSet = new Set(schema.required);
    const properties = Object.entries(schema.properties ?? {}).map(
      ([name, property]): SchemaProperty => ({
        name,
        required: requiredSet.has(name),
        node: nodeFor({ schema: property, root, stack, depth: depth + 1 }),
      }),
    );
    const extra = schema.additionalProperties;
    const hasExtra = extra !== undefined && extra !== false;
    const extraNode =
      hasExtra && typeof extra === "object" && Object.keys(extra).length > 0
        ? nodeFor({ schema: extra, root, stack, depth: depth + 1 })
        : undefined;
    if (properties.length === 0 && hasExtra) {
      return {
        ...baseNode({
          schema,
          kind: "record",
          typeLabel: recordTypeLabel({ values: extraNode ?? "unknown" }),
        }),
        ...(extraNode ? { values: extraNode } : {}),
      };
    }
    if (properties.length === 0 && schema.type === "object" && !hasExtra) {
      return {
        ...baseNode({ schema, kind: "object", typeLabel: "object" }),
        properties: [],
      };
    }
    return {
      ...baseNode({ schema, kind: "object", typeLabel: "object" }),
      properties,
      ...(hasExtra ? { values: extraNode ?? baseNode({ schema: {}, kind: "any", typeLabel: "unknown" }) } : {}),
    };
  }

  if (schema.type === "array") {
    const items = schema.items
      ? nodeFor({ schema: schema.items, root, stack, depth: depth + 1 })
      : baseNode({ schema: {}, kind: "any", typeLabel: "unknown" });
    return {
      ...baseNode({ schema, kind: "array", typeLabel: `Array<${items.typeLabel}>` }),
      items,
      constraints: constraintsOf({ schema }),
    };
  }

  if (typeof schema.type === "string") {
    return {
      ...baseNode({ schema, kind: "primitive", typeLabel: schema.type }),
      constraints: constraintsOf({ schema }),
    };
  }

  return baseNode({ schema, kind: "any", typeLabel: "unknown" });
}

/** Build the presentation tree for `schema` (the root of a document with `$defs`). */
export function buildSchemaTree({ schema }: { schema: JsonSchema }): SchemaNode {
  return nodeFor({ schema, root: schema, stack: [], depth: 0 });
}

// =============================================================================
// Example payloads
// =============================================================================

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/** Marks "leave this property out" (a recursive optional back-edge). */
const OMIT = Symbol("omit");

const FORMAT_SAMPLES: Record<string, string> = {
  uuid: "3f2b8c1e-5d4a-4b7e-9a10-2c6f8e1d7a90",
  "date-time": "2026-01-15T09:30:00.000Z",
  date: "2026-01-15",
  time: "09:30:00",
  email: "user@example.com",
  uri: "https://example.com",
  url: "https://example.com",
  hostname: "example.com",
  ipv4: "192.0.2.1",
  ipv6: "2001:db8::1",
  duration: "PT5M",
};

function toJson(value: unknown): JsonValue {
  if (value === null) return null;
  if (["string", "number", "boolean"].includes(typeof value)) {
    return value as string | number | boolean;
  }
  if (Array.isArray(value)) return value.map((entry) => toJson(entry));
  if (typeof value === "object") {
    const out: { [key: string]: JsonValue } = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = toJson(entry);
    }
    return out;
  }
  return null;
}

function example({
  schema,
  root,
  stack,
  depth,
}: {
  schema: JsonSchema;
  root: JsonSchema;
  stack: string[];
  depth: number;
}): JsonValue | typeof OMIT {
  if (depth > 8) return OMIT;
  if (schema.example !== undefined) return toJson(schema.example);
  if (schema.examples && schema.examples.length > 0) return toJson(schema.examples[0]);
  if (schema.default !== undefined) return toJson(schema.default);
  if (schema.const !== undefined) return toJson(schema.const);
  if (schema.enum && schema.enum.length > 0) {
    return toJson(schema.enum.find((v) => v !== null) ?? null);
  }

  if (schema.$ref) {
    if (stack.includes(schema.$ref)) return OMIT;
    const resolved = resolveRef({ ref: schema.$ref, root });
    if (!resolved) return null;
    return example({ schema: resolved.schema, root, stack: [...stack, schema.$ref], depth });
  }
  if (schema.allOf && schema.allOf.length > 0) {
    return example({ schema: mergeAllOf({ schema, root }), root, stack, depth });
  }
  const variants = schema.oneOf ?? schema.anyOf;
  if (variants && variants.length > 0) {
    const first = variants.find((v) => !isNullSchema(v)) ?? variants[0];
    return first ? example({ schema: first, root, stack, depth }) : null;
  }

  const type = Array.isArray(schema.type)
    ? (schema.type.find((t) => t !== "null") ?? "null")
    : schema.type;

  if (type === "object" || schema.properties) {
    const out: { [key: string]: JsonValue } = {};
    const required = new Set(schema.required);
    for (const [key, property] of Object.entries(schema.properties ?? {})) {
      const value = example({ schema: property, root, stack, depth: depth + 1 });
      if (value === OMIT) {
        if (required.has(key)) out[key] = null;
        continue;
      }
      out[key] = value;
    }
    if (
      Object.keys(out).length === 0 &&
      typeof schema.additionalProperties === "object"
    ) {
      const value = example({ schema: schema.additionalProperties, root, stack, depth: depth + 1 });
      out.key = value === OMIT ? null : value;
    }
    return out;
  }
  if (type === "array") {
    if (!schema.items) return [];
    const value = example({ schema: schema.items, root, stack, depth: depth + 1 });
    return value === OMIT ? [] : [value];
  }
  switch (type) {
    case "string": {
      if (schema.format && FORMAT_SAMPLES[schema.format]) {
        return FORMAT_SAMPLES[schema.format] ?? "string";
      }
      return "string";
    }
    case "integer":
    case "number": {
      return schema.minimum ?? (schema.exclusiveMinimum === undefined ? 0 : schema.exclusiveMinimum + 1);
    }
    case "boolean": {
      return true;
    }
    default: {
      return null;
    }
  }
}

/** A realistic example value for `schema` (`example` > `default` > `enum[0]` > typed sample). */
export function schemaToExample({ schema }: { schema: JsonSchema }): JsonValue {
  const value = example({ schema, root: schema, stack: [], depth: 0 });
  return value === OMIT ? null : value;
}

/**
 * Whether the schema accepts nothing but an object with no required keys, i.e.
 * the call can be made with no input at all.
 */
export function inputIsOptional({ schema }: { schema: JsonSchema }): boolean {
  if (schema.type !== undefined && schema.type !== "object" && !Array.isArray(schema.type)) {
    return false;
  }
  return (schema.required ?? []).length === 0;
}
