import { toInputJsonSchema, toJsonSchema } from "@checkstack/backend-api";
import type { RegisteredAiTool } from "../tool-registry";

/** MCP tool annotations (spec 2025-06-18 `ToolAnnotations`). */
export interface McpToolAnnotations {
  title: string;
  readOnlyHint: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint: boolean;
}

/** One entry of a `tools/list` response. */
export interface McpToolDescriptor {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations: McpToolAnnotations;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether a JSON schema describes an object (MCP `outputSchema` rule). */
export function isObjectJsonSchema(
  schema: unknown,
): schema is Record<string, unknown> {
  return isPlainObject(schema) && schema.type === "object";
}

/**
 * A human title from a tool name: `catalog_listSystems` becomes
 * `Catalog list systems`.
 */
export function humanizeToolName({ name }: { name: string }): string {
  const words = name
    .replaceAll(/([a-z\d])([A-Z])/g, "$1 $2")
    .replaceAll(/[_.-]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Whether `tools/call` returns `structuredContent` for this tool, and hence
 * whether `outputSchema` may be advertised: an object output schema, and no
 * `projectResult` (a projected result would not match the full schema).
 * When true, `tools/call` sends the FULL output as `structuredContent` even if
 * the model-facing text was clamped, so the advertised schema always holds.
 */
export function hasStructuredOutput({
  tool,
}: {
  tool: RegisteredAiTool;
}): boolean {
  return (
    tool.output !== undefined &&
    tool.projectResult === undefined &&
    isObjectJsonSchema(toJsonSchema(tool.output))
  );
}

/**
 * The MCP descriptor of a registered tool. Both JSON schemas come from the
 * tool's zod schemas (the same serializer the OpenAPI generator uses), never
 * from hand-written JSON.
 */
export function describeMcpTool({
  tool,
}: {
  tool: RegisteredAiTool;
}): McpToolDescriptor {
  const title = humanizeToolName({ name: tool.name });
  const annotations: McpToolAnnotations =
    tool.effect === "read"
      ? {
          title,
          readOnlyHint: true,
          idempotentHint: true,
          openWorldHint: false,
        }
      : {
          title,
          readOnlyHint: false,
          destructiveHint: tool.effect === "destructive",
          openWorldHint: false,
        };
  return {
    name: tool.name,
    title,
    description: tool.description,
    inputSchema: toInputJsonSchema(tool.input),
    // MCP requires an OBJECT schema here; the official SDK rejects the whole
    // tools/list response otherwise.
    ...(hasStructuredOutput({ tool }) && tool.output
      ? { outputSchema: toJsonSchema(tool.output) }
      : {}),
    annotations,
  };
}
