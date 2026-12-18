import type { AuthUser } from "@checkstack/backend-api";
import type { createProposeApplyService } from "../propose-apply/service";
import type { PrincipalRpcClients } from "../tool-executor";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";

export interface McpMutationResult {
  /** One-line description of what was changed. */
  summary: string;
  /** The tool's own result. */
  result: unknown;
  /** The `ai_tool_calls` audit row of the applied change. */
  toolCallId: string;
}

/**
 * Applies one mutate / destructive tool call for an MCP request. The MCP
 * client's own tool approval is the consent, so the call is applied directly.
 */
export interface McpToolMutator {
  apply(args: {
    tool: RegisteredAiTool;
    /** Arguments already validated against the tool's input schema. */
    input: unknown;
    principal: AuthUser;
    /** The caller's opaque OAuth bearer token (forwarded verbatim). */
    bearerToken: string;
  }): Promise<McpMutationResult>;
}

/**
 * The mutator over the SAME propose -> apply service chat AUTO mode uses:
 * `propose` re-checks `isAllowed` and writes the `proposed` audit row, `apply`
 * re-checks it again, atomically consumes the single-use token and writes the
 * `applied` row. The only difference from the human flow is that the token is
 * consumed in-process right away, under transport `mcp`. Both steps run through
 * a client bound to the caller's bearer token, so handler authz applies.
 */
export function createProposeApplyMutator({
  proposeApply,
  clients,
}: {
  proposeApply: Pick<
    ReturnType<typeof createProposeApplyService>,
    "propose" | "apply"
  >;
  clients: Pick<PrincipalRpcClients, "forBearer">;
}): McpToolMutator {
  return {
    async apply({ tool, input, principal, bearerToken }) {
      const rpcClient = clients.forBearer(bearerToken);
      const proposal = await proposeApply.propose({
        principal,
        toolName: tool.name,
        input,
        transport: "mcp",
        rpcClient,
      });
      const applied = await proposeApply.apply({
        principal,
        token: proposal.token,
        transport: "mcp",
        rpcClient,
      });
      return {
        summary: proposal.summary,
        result: applied.result,
        toolCallId: applied.toolCallId,
      };
    },
  };
}
