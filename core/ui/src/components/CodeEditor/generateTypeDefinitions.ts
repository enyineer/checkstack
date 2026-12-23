import type { JsonSchemaProperty } from "../DynamicForm/types";

/**
 * Convert a JSON Schema to a TypeScript type string.
 * Handles objects, arrays, primitives, and enums.
 *
 * Exported for reuse by `scriptContext.ts`, which uses the same converter
 * to build typed `context` blocks for
 * inline-script editors.
 */
export function jsonSchemaToTypeScript(
  schema: JsonSchemaProperty,
  indent: number = 0,
): string {
  const pad = "  ".repeat(indent);

  // Object type with properties
  if (schema.type === "object" && schema.properties) {
    const props = Object.entries(schema.properties)
      .map(([key, propSchema]) => {
        const optional = schema.required?.includes(key) ? "" : "?";
        const type = jsonSchemaToTypeScript(propSchema, indent + 1);
        const description = propSchema.description
          ? `/** ${propSchema.description} */\n${pad}  `
          : "";
        return `${description}readonly ${key}${optional}: ${type};`;
      })
      .map((line) =>
        line
          .split("\n")
          .map((l) => `${pad}  ${l}`)
          .join("\n"),
      )
      .join("\n");
    return `{\n${props}\n${pad}}`;
  }

  // Array type
  if (schema.type === "array" && schema.items) {
    const itemType = jsonSchemaToTypeScript(schema.items, indent);
    return `readonly ${itemType}[]`;
  }

  // Enum type
  if (schema.enum) {
    return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
  }

  // Primitive types
  if (schema.type === "string") return "string";
  if (schema.type === "number" || schema.type === "integer") return "number";
  if (schema.type === "boolean") return "boolean";
  if (schema.type === "null") return "null";

  // Record/dictionary type
  if (schema.type === "object" && schema.additionalProperties) {
    const valueType =
      typeof schema.additionalProperties === "object"
        ? jsonSchemaToTypeScript(schema.additionalProperties, indent)
        : "unknown";
    return `Record<string, ${valueType}>`;
  }

  // Fallback
  return "unknown";
}
