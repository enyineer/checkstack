import { pairSecretItems } from "@checkstack/common/host";
import type { JsonSchema, JsonSchemaProperty } from "./types";

/**
 * Which secrets of a form are stored, field by field.
 *
 * An API lists the stored secrets of a config as dotted paths
 * (`auth.password`, `webhooks.1.token`) that describe the config AS LOADED.
 * While the person edits, list items move and change, and a union switches its
 * branch. The backend keeps a blank secret only when it is certain what it
 * belongs to (`pairSecretItems`), so the form applies the same rule: a field
 * says "stored" exactly when saving it blank keeps the value.
 */

type Node = JsonSchemaProperty | undefined;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const variantsOf = (node: Node): JsonSchemaProperty[] =>
  node?.oneOf ?? node?.anyOf ?? [];

/** The object schema a value belongs to, through a union's discriminator. */
export function objectNode(node: Node, value: unknown): Node {
  const variants = variantsOf(node);
  if (variants.length === 0) return node;
  const objects = variants.filter((variant) => variant.properties);
  if (!isRecord(value)) return objects[0];
  return (
    objects.find((variant) =>
      Object.entries(variant.properties ?? {}).every(
        ([key, property]) =>
          property.const === undefined || property.const === value[key],
      ),
    ) ?? objects[0]
  );
}

function childNode(node: Node, value: unknown, key: string): Node {
  const object = objectNode(node, value);
  const property = object?.properties?.[key];
  if (property) return property;
  const rest = object?.additionalProperties;
  return typeof rest === "object" ? rest : undefined;
}

/** A value without its secrets, as the backend compares list items. */
function withoutSecrets(node: Node, value: unknown): unknown {
  if (node?.["x-secret"] === true) return "";
  if (Array.isArray(value)) {
    return value.map((item) => withoutSecrets(node?.items, item));
  }
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, child]): [string, Node, unknown] => [
        key,
        childNode(node, value, key),
        child,
      ])
      .filter(([, property]) => property?.["x-secret"] !== true)
      .map(([key, property, child]) => [key, withoutSecrets(property, child)]),
  );
}

/**
 * What sits at a dotted path of `value`: a secret `field` of an object, a
 * secret `entry` (a list item or a record value, whose place is data), or
 * neither.
 */
export function secretAtPath({
  schema,
  value,
  path,
}: {
  schema: JsonSchema;
  value: unknown;
  path: string;
}): "field" | "entry" | undefined {
  let node: Node = schema as JsonSchemaProperty;
  let current = value;
  let kind: "field" | "entry" = "field";
  for (const segment of path.split(".")) {
    if (!node) return undefined;
    if (node.type === "array") {
      kind = "entry";
      node = node.items;
      current = Array.isArray(current) ? current[Number(segment)] : undefined;
    } else {
      kind = objectNode(node, current)?.properties?.[segment] ? "field" : "entry";
      node = childNode(node, current, segment);
      current = isRecord(current) ? current[segment] : undefined;
    }
  }
  return node?.["x-secret"] === true ? kind : undefined;
}

/** Whether a stored path goes through a list, so it needs the loaded value. */
export function pathsNeedBaseline(paths: readonly string[]): boolean {
  return paths.some((path) =>
    path.split(".").some((segment) => /^\d+$/.test(segment)),
  );
}

/**
 * The stored paths of `loaded` as paths of the edited `value`, without those a
 * blank save would not keep.
 */
export function storedPathsNow({
  schema,
  loaded,
  value,
  stored,
}: {
  schema: JsonSchema;
  loaded: Record<string, unknown>;
  value: Record<string, unknown>;
  stored: readonly string[];
}): string[] {
  const locate = (path: string): string | undefined => {
    let node: Node = schema as JsonSchemaProperty;
    let before: unknown = loaded;
    let now: unknown = value;
    const out: string[] = [];
    for (const segment of path.split(".")) {
      if (node?.type === "array") {
        const items: Node = node.items;
        const list = (list_: unknown) =>
          Array.isArray(list_)
            ? list_.map((item: unknown) => withoutSecrets(items, item))
            : [];
        const at = pairSecretItems({
          incoming: list(now),
          stored: list(before),
        }).indexOf(Number(segment));
        if (at === -1) return undefined;
        out.push(String(at));
        before = Array.isArray(before) ? before[Number(segment)] : undefined;
        now = Array.isArray(now) ? now[at] : undefined;
        node = items;
        continue;
      }
      if (
        variantsOf(node).length > 0 &&
        isRecord(before) &&
        isRecord(now) &&
        objectNode(node, before) !== objectNode(node, now)
      ) {
        return undefined;
      }
      const declared = objectNode(node, now)?.properties?.[segment];
      // A record entry that was removed is gone; a declared field is not.
      if (!declared && !(isRecord(now) && segment in now)) return undefined;
      out.push(segment);
      node = childNode(node, now, segment);
      before = isRecord(before) ? before[segment] : undefined;
      now = isRecord(now) ? now[segment] : undefined;
    }
    return out.join(".");
  };
  return stored
    .map((path) => locate(path))
    .filter((path): path is string => path !== undefined);
}

/** @perCopy remembers what it computed from the schema itself. */
const relaxedSchemas = new WeakMap<object, Map<string, JsonSchema>>();

/**
 * `schema` where the stored secrets at `stored` may be absent. Dropping the
 * "required" problem afterwards is not enough inside a union: no branch would
 * match, and the person would be told to pick another type.
 */
export function withKeptSecretsOptional({
  schema,
  stored,
}: {
  schema: JsonSchema;
  stored: readonly string[];
}): JsonSchema {
  if (stored.length === 0) return schema;
  const key = stored.join("\n");
  const known = relaxedSchemas.get(schema)?.get(key);
  if (known) return known;

  const relax = (
    node: JsonSchemaProperty,
    paths: readonly string[][],
  ): JsonSchemaProperty => {
    if (paths.length === 0) return node;
    const next: JsonSchemaProperty = { ...node };
    const below = paths.map((path) => path.slice(1));
    if (node.items) next.items = relax(node.items, below);
    if (typeof node.additionalProperties === "object") {
      next.additionalProperties = relax(node.additionalProperties, below);
    }
    if (node.oneOf) next.oneOf = node.oneOf.map((variant) => relax(variant, paths));
    if (node.anyOf) next.anyOf = node.anyOf.map((variant) => relax(variant, paths));
    if (node.properties) {
      next.properties = Object.fromEntries(
        Object.entries(node.properties).map(([name, property]) => [
          name,
          relax(
            property,
            paths
              .filter((path) => path[0] === name && path.length > 1)
              .map((path) => path.slice(1)),
          ),
        ]),
      );
      next.required = node.required?.filter(
        (name) =>
          node.properties?.[name]?.["x-secret"] !== true ||
          !paths.some((path) => path.length === 1 && path[0] === name),
      );
    }
    return next;
  };
  const relaxed = relax(
    schema as JsonSchemaProperty,
    stored.map((path) => path.split(".")),
  ) as JsonSchema;
  const cache = relaxedSchemas.get(schema) ?? new Map<string, JsonSchema>();
  cache.set(key, relaxed);
  relaxedSchemas.set(schema, cache);
  return relaxed;
}
