import { z } from "zod";

/**
 * Typed entity references.
 *
 * An artifact type (or a trigger / outcome payload) marks which of its fields
 * hold the id of a platform entity, e.g. "this string is a catalog system id".
 * The mark lives on the zod schema as metadata (`x-entity`), so it is
 * readable from the zod schema itself AND from the JSON Schema served to the
 * editor and to AI agents:
 *
 * ```ts
 * const incidentData = z.object({
 *   incidentId: z.string(),
 *   systemIds: entityRefArray("catalog.system"),
 * });
 * // JSON Schema: { systemIds: { type: "array", items: { type: "string", "x-entity": "catalog.system" } } }
 * ```
 *
 * This is the bridge between artifacts and targets: anything that knows which
 * systems an artifact is about can be targeted (see the run's subject,
 * `{ subject: true }` targets).
 */

/** The JSON Schema / zod metadata key carrying an entity reference's kind. */
export const ENTITY_REF_META_KEY = "x-entity";

/**
 * Entity kinds a reference may point at. Qualified like resource types
 * (`<plugin>.<noun>`), so the same string names the kind everywhere.
 *
 * The three kinds below are the ones the platform itself reads: a run's
 * subject is "the systems (and environment) a run is about" and is derived from
 * `catalog.system` / `catalog.environment` references. A domain plugin can mark
 * a field with ANY other qualified kind (`oncall.schedule`) with no change here;
 * the kind is then ordinary reference metadata the editor and agents can use.
 */
export const ENTITY_REF_KINDS = [
  "catalog.system",
  "catalog.group",
  "catalog.environment",
] as const;

/** A qualified entity kind, `<pluginId>.<noun>`. */
export const EntityRefKindSchema = z.templateLiteral([z.string(), ".", z.string()]);

export type EntityRefKind = `${string}.${string}`;

/**
 * The entity kinds a run's SUBJECT is made of. Declared in ONE place so the
 * run-subject resolution and the outcome payload name them through these
 * constants, never as string literals.
 */
export const RUN_SUBJECT_KINDS = {
  /** The systems a run is about (`subject.systems`). */
  system: "catalog.system",
  /** The environment slice of a per-environment instance (`subject.environment`). */
  environment: "catalog.environment",
} as const satisfies Record<string, EntityRefKind>;

/** A string field holding the id of an entity of `kind`. */
export function entityRef(kind: EntityRefKind) {
  return z.string().meta({ [ENTITY_REF_META_KEY]: kind });
}

/** A list of ids of entities of `kind`. */
export function entityRefArray(kind: EntityRefKind) {
  return z.array(entityRef(kind));
}

// ─── Extraction ───────────────────────────────────────────────────────────

/** A JSON Schema node, as far as entity-ref extraction reads it. */
type JsonSchemaNode = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Most nodes one extraction visits (guards against hostile / cyclic data). */
const MAX_VISITS = 10_000;

function resolveRef(
  node: JsonSchemaNode,
  root: JsonSchemaNode,
): JsonSchemaNode | undefined {
  const ref = node["$ref"];
  if (typeof ref !== "string") return node;
  if (ref === "#") return root;
  const match = /^#\/(\$defs|definitions)\/(.+)$/.exec(ref);
  if (!match) return undefined;
  const defs = root[match[1]!];
  if (!isRecord(defs)) return undefined;
  const target = defs[match[2]!];
  return isRecord(target) ? target : undefined;
}

/**
 * Every id of `kind` found in `data`, walking `data` along a JSON Schema
 * (`properties`, `items`, `additionalProperties`, `anyOf` / `oneOf` /
 * `allOf`, local `$ref`s). Order of first appearance, de-duplicated. Values
 * that are not non-empty strings are ignored.
 *
 * Works on the JSON Schema a registered artifact type serves, so the editor
 * and the backend read refs the same way.
 */
export function extractEntityRefsFromJsonSchema({
  jsonSchema,
  data,
  kind,
}: {
  jsonSchema: Record<string, unknown>;
  data: unknown;
  kind: EntityRefKind;
}): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  let visits = 0;

  const visit = (rawNode: unknown, value: unknown, depth: number): void => {
    if (visits++ > MAX_VISITS || depth > 64) return;
    if (!isRecord(rawNode)) return;
    const node = resolveRef(rawNode, jsonSchema);
    if (!node) return;

    if (node[ENTITY_REF_META_KEY] === kind && typeof value === "string" && value.length > 0 && !seen.has(value)) {
        seen.add(value);
        found.push(value);
      }

    for (const combinator of ["anyOf", "oneOf", "allOf"] as const) {
      const branches = node[combinator];
      if (Array.isArray(branches)) {
        for (const branch of branches) visit(branch, value, depth + 1);
      }
    }

    if (Array.isArray(value)) {
      const items = node["items"];
      if (isRecord(items)) {
        for (const item of value) visit(items, item, depth + 1);
      }
      return;
    }

    if (isRecord(value)) {
      const properties = isRecord(node["properties"]) ? node["properties"] : {};
      const additional = node["additionalProperties"];
      for (const [key, child] of Object.entries(value)) {
        const childSchema = properties[key] ?? (isRecord(additional) ? additional : undefined);
        if (childSchema !== undefined) visit(childSchema, child, depth + 1);
      }
    }
  };

  visit(jsonSchema, data, 0);
  return found;
}

/** @perCopy a cache of derived JSON Schemas. */
const jsonSchemaCache = new WeakMap<z.ZodType, Record<string, unknown>>();

/** The JSON Schema of a zod schema, as entity-ref extraction reads it (memoized per schema object). */
function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const cached = jsonSchemaCache.get(schema);
  if (cached) return cached;
  const jsonSchema = z.toJSONSchema(schema, {
    unrepresentable: "any",
    io: "output",
  }) as Record<string, unknown>;
  jsonSchemaCache.set(schema, jsonSchema);
  return jsonSchema;
}

/**
 * Every id of `kind` in `data`, read through the zod schema's `x-entity`
 * marks (see {@link entityRef}). E.g. the systems an incident artifact is
 * about: `extractEntityRefs({ schema, data, kind: "catalog.system" })`.
 */
export function extractEntityRefs({
  schema,
  data,
  kind,
}: {
  schema: z.ZodType;
  data: unknown;
  kind: EntityRefKind;
}): string[] {
  return extractEntityRefsFromJsonSchema({
    jsonSchema: jsonSchemaOf(schema),
    data,
    kind,
  });
}
