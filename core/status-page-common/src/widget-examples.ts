import { z } from "zod";

/**
 * Agent-facing descriptions of a widget's config, derived from the SAME JSON
 * Schema `listWidgetTypes` serves (so they can never drift from the schema the
 * builder renders and the backend validates against):
 *
 * - {@link widgetResourceFields}: every config field that holds a resource id
 *   (a `field.resource` hint), with the resource type, so an agent knows which
 *   ids it must look up and of what kind.
 * - {@link deriveWidgetExampleConfig}: a complete example config. Resource ids
 *   it cannot know are written as {@link resourceIdPlaceholder} strings, which
 *   the AI dry run rejects until they are replaced with real ids.
 */

/** A config field that holds one or more resource ids. */
export const WidgetResourceFieldSchema = z.object({
  /** Dotted path inside the config; `[]` marks an array element, e.g. `items[].systemId`. */
  path: z.string(),
  /** Qualified resource type, e.g. `catalog.system`. */
  resourceType: z.string(),
  /** The field holds an array of ids. */
  multiple: z.boolean(),
});
export type WidgetResourceField = z.infer<typeof WidgetResourceFieldSchema>;

type JsonNode = Record<string, unknown>;

function isNode(value: unknown): value is JsonNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resourceHint(
  node: JsonNode,
): { type: string; multiple: boolean } | undefined {
  const hint = node["x-resource"];
  if (!isNode(hint) || typeof hint.type !== "string") return undefined;
  return { type: hint.type, multiple: hint.multiple === true };
}

function propertiesOf(node: JsonNode): Array<[string, JsonNode]> {
  const props = node.properties;
  if (!isNode(props)) return [];
  return Object.entries(props).filter((entry): entry is [string, JsonNode] =>
    isNode(entry[1]),
  );
}

/** The placeholder written where an example needs a real resource id. */
export function resourceIdPlaceholder(resourceType: string): string {
  return `<${resourceType} id>`;
}

const PLACEHOLDER_PATTERN = /^<[a-z][\w-]*\.[\w-]+ id>$/;

/** True for a {@link resourceIdPlaceholder} string left in a draft. */
export function isResourceIdPlaceholder(value: unknown): boolean {
  return typeof value === "string" && PLACEHOLDER_PATTERN.test(value);
}

/** Every resource-id field of a widget config JSON Schema, depth first. */
export function widgetResourceFields(
  configSchema: Record<string, unknown>,
): WidgetResourceField[] {
  const out: WidgetResourceField[] = [];
  const walk = (node: JsonNode, prefix: string): void => {
    for (const [key, child] of propertiesOf(node)) {
      const path = prefix ? `${prefix}.${key}` : key;
      const hint = resourceHint(child);
      if (hint) {
        out.push({ path, resourceType: hint.type, multiple: hint.multiple });
        continue;
      }
      if (isNode(child.items)) {
        walk(child.items, `${path}[]`);
      } else {
        walk(child, path);
      }
    }
  };
  walk(configSchema, "");
  return out;
}

function containsResource(node: JsonNode): boolean {
  if (resourceHint(node)) return true;
  if (isNode(node.items) && containsResource(node.items)) return true;
  return propertiesOf(node).some(([, child]) => containsResource(child));
}

function typeOf(node: JsonNode): string | undefined {
  const type = node.type;
  if (typeof type === "string") return type;
  if (Array.isArray(type)) {
    return type.find((t): t is string => typeof t === "string" && t !== "null");
  }
  return undefined;
}

/** An example value for one JSON Schema node, or `undefined` to leave it out. */
function exampleValue(node: JsonNode, required: boolean): unknown {
  const hint = resourceHint(node);
  if (hint && (required || node.default === undefined)) {
    const placeholder = resourceIdPlaceholder(hint.type);
    return hint.multiple ? [placeholder] : placeholder;
  }
  const type = typeOf(node);
  // An array of objects that bind resources (one row per system): show one row.
  if (
    type === "array" &&
    isNode(node.items) &&
    typeOf(node.items) === "object" &&
    containsResource(node.items)
  ) {
    return [exampleValue(node.items, true)];
  }
  if (type === "object" && isNode(node.properties)) {
    const requiredKeys = new Set(
      Array.isArray(node.required)
        ? node.required.filter((k): k is string => typeof k === "string")
        : [],
    );
    const out: Record<string, unknown> = {};
    for (const [key, child] of propertiesOf(node)) {
      const value = exampleValue(child, requiredKeys.has(key));
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  if (node.default !== undefined) return node.default;
  if (!required) return undefined;
  if (Array.isArray(node.enum) && node.enum.length > 0) return node.enum[0];
  switch (type) {
    case "string": {
      // A URL placeholder may be elided ("https://…/logo.png"); use a valid one.
      if (node.format === "uri") return "https://example.com";
      if (typeof node["x-placeholder"] === "string") return node["x-placeholder"];
      const title = typeof node.title === "string" ? node.title : "text";
      return title;
    }
    case "integer":
    case "number": {
      return typeof node.minimum === "number" ? node.minimum : 1;
    }
    case "boolean": {
      return false;
    }
    case "array": {
      return [];
    }
    default: {
      return undefined;
    }
  }
}

/**
 * A complete example config for a widget: the owner's own `example` when it
 * declares one, else one derived from the config JSON Schema (its defaults, a
 * value for every required field, one row for a list of bound resources and a
 * {@link resourceIdPlaceholder} for each resource id it cannot know).
 */
export function deriveWidgetExampleConfig({
  configSchema,
  example,
}: {
  configSchema: Record<string, unknown>;
  example?: Record<string, unknown>;
}): Record<string, unknown> {
  if (example) return example;
  const value = exampleValue(configSchema, true);
  return isNode(value) ? value : {};
}

/**
 * Paths of every {@link resourceIdPlaceholder} left in a config, so a draft
 * copied from an example is rejected until each id is a real one.
 */
export function findResourceIdPlaceholders(
  value: unknown,
  path: Array<string | number> = [],
): Array<Array<string | number>> {
  if (isResourceIdPlaceholder(value)) return [path];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findResourceIdPlaceholders(item, [...path, index]),
    );
  }
  if (isNode(value)) {
    return Object.entries(value).flatMap(([key, item]) =>
      findResourceIdPlaceholders(item, [...path, key]),
    );
  }
  return [];
}
