import { toInputJsonSchema } from "@checkstack/backend-api";
import { resolveText } from "@checkstack/common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";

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
  annotations: McpToolAnnotations;
}

/**
 * The MCP descriptor of a registered tool. The input JSON schema comes from
 * the tool's zod schema (the same serializer the OpenAPI generator uses), never
 * from hand-written JSON.
 *
 * No `outputSchema` is advertised, on purpose. The model never needs it (it
 * reads the result, not its schema), it was the largest part of `tools/list`
 * (most of the payload for clients that load every tool up front), and
 * advertising it obliges every `tools/call` to return the FULL output as
 * `structuredContent`. Clients such as Claude Code show `structuredContent` to
 * the model INSTEAD of the text block, which bypassed both the per-result size
 * clamp and the untrusted-data wrapper. Without it, the clamped and wrapped text
 * block is the only result the model sees.
 */
export function describeMcpTool({
  tool,
}: {
  tool: RegisteredAiTool;
}): McpToolDescriptor {
  const title = resolveText(tool.title);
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
    annotations,
  };
}
