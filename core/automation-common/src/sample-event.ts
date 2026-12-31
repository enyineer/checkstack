/**
 * Build a believable example payload from a JSON Schema: every field filled
 * (default -> example -> first enum member -> a typed placeholder). Shared by
 * the editor ("test with a sample event", example values) and the backend
 * (event checks and example scope for an automation that never ran).
 */

interface SchemaNode {
  type?: string | string[];
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  enum?: unknown[];
  default?: unknown;
  examples?: unknown[];
  format?: string;
  anyOf?: SchemaNode[];
  oneOf?: SchemaNode[];
}

const MAX_DEPTH = 3;

function sampleNode(node: SchemaNode | undefined, depth: number): unknown {
  if (!node) return null;
  if (node.default !== undefined) return node.default;
  if (node.examples && node.examples.length > 0) return node.examples[0];
  if (node.enum && node.enum.length > 0) return node.enum[0];
  const variant = node.anyOf?.find((v) => v.type !== "null") ?? node.oneOf?.[0];
  if (variant) return sampleNode(variant, depth);
  const type = Array.isArray(node.type)
    ? node.type.find((t) => t !== "null")
    : node.type;
  switch (type) {
    case "object": {
      if (depth >= MAX_DEPTH) return {};
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(node.properties ?? {})) {
        out[key] = sampleNode(child, depth + 1);
      }
      return out;
    }
    case "array": {
      return depth >= MAX_DEPTH ? [] : [sampleNode(node.items, depth + 1)];
    }
    case "string": {
      return node.format === "date-time" ? "2026-01-01T12:00:00.000Z" : "example";
    }
    case "number":
    case "integer": {
      return 1;
    }
    case "boolean": {
      return true;
    }
    default: {
      return null;
    }
  }
}

export function sampleEventPayload(schema: unknown): Record<string, unknown> {
  const value = sampleNode(schema as SchemaNode | undefined, 0);
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
