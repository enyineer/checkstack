import { z } from "zod";

/** Upper bound on any resource id carried in a request (ids are UUIDs). */
export const MAX_RESOURCE_ID_CHARS = 255;

/**
 * A bounded resource id for request inputs (system, check, incident, stream
 * ids ...). An id is only looked up, never parsed, so the schema bounds the
 * length without constraining the format.
 */
export const ResourceIdSchema = z.string().min(1).max(MAX_RESOURCE_ID_CHARS);

/** True for a property name that carries a resource id (`id`, `fooId`, `ids`, `fooIds`). */
const isIdPropertyName = (name: string): boolean =>
  name === "id" || name === "ids" || /[a-z]Ids?$/.test(name);

interface JsonSchemaNode {
  type?: string | string[];
  maxLength?: number;
  format?: string;
  properties?: Record<string, JsonSchemaNode>;
  items?: JsonSchemaNode;
  anyOf?: JsonSchemaNode[];
  oneOf?: JsonSchemaNode[];
  allOf?: JsonSchemaNode[];
  additionalProperties?: JsonSchemaNode | boolean;
}

const isString = (node: JsonSchemaNode): boolean =>
  node.type === "string" ||
  (Array.isArray(node.type) && node.type.includes("string"));

/** A string node is bounded when it has a max length or a fixed-width format. */
function stringIsBounded(node: JsonSchemaNode): boolean {
  return node.maxLength !== undefined || node.format === "uuid";
}

function idNodeIsUnbounded(node: JsonSchemaNode): boolean {
  if (isString(node)) return !stringIsBounded(node);
  if (node.type === "array" && node.items) return idNodeIsUnbounded(node.items);
  const variants = [...(node.anyOf ?? []), ...(node.oneOf ?? [])];
  return variants.some((variant) => idNodeIsUnbounded(variant));
}

function collectUnbounded({
  node,
  path,
  out,
}: {
  node: JsonSchemaNode;
  path: string;
  out: string[];
}): void {
  for (const [name, child] of Object.entries(node.properties ?? {})) {
    const childPath = path ? `${path}.${name}` : name;
    if (isIdPropertyName(name) && idNodeIsUnbounded(child)) {
      out.push(childPath);
    }
    collectUnbounded({ node: child, path: childPath, out });
  }
  if (node.items) {
    collectUnbounded({ node: node.items, path: `${path}[]`, out });
  }
  for (const variant of [
    ...(node.anyOf ?? []),
    ...(node.oneOf ?? []),
    ...(node.allOf ?? []),
  ]) {
    collectUnbounded({ node: variant, path, out });
  }
}

/**
 * Paths of every id-named input field (`id`, `fooId`, `ids`, `fooIds`) of a
 * request schema that accepts an UNBOUNDED string. A guard for contract tests:
 * every id a caller sends must carry a maximum length (use
 * {@link ResourceIdSchema}), so a request cannot smuggle a megabyte "id" into a
 * lookup, a log line or a cache key.
 *
 * @example
 * ```ts
 * expect(findUnboundedIdFields({ schema: inputSchemaOf(proc) })).toEqual([]);
 * ```
 */
export function findUnboundedIdFields({
  schema,
}: {
  schema: z.ZodType;
}): string[] {
  const json = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
  }) as JsonSchemaNode;
  const out: string[] = [];
  collectUnbounded({ node: json, path: "", out });
  return out;
}

/**
 * Alias of {@link ResourceIdSchema}: the canonical bounded id for procedure
 * inputs. Chain `.describe(...)` to say where the caller finds the id.
 */
export const idSchema = ResourceIdSchema;
export type Id = z.infer<typeof idSchema>;
