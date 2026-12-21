import type { AuthUser } from "@checkstack/backend-api";
import {
  aiAccess,
  FindToolsInputSchema,
  FindToolsOutputSchema,
  type AiTransport,
  type FindToolsInput,
  type FindToolsOutput } from "@checkstack/ai-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { rankTools } from "./rank-tools";

/** Registry (provider-safe) name of the discovery tool. */
export const FIND_TOOLS_TOOL_NAME = "ai_findTools";

/**
 * `ai.findTools`: discover the tools the principal may call, by keyword.
 *
 * The platform exposes a tool for everything a user can do, which is far too
 * many to offer a model at once. Chat and headless agents therefore start with
 * only the core tools and call this one to find the rest; every tool it
 * returns is then callable for the rest of the conversation or run (the
 * activation itself lives in the loop, see `activation.logic.ts`).
 *
 * `getCandidates` supplies the principal's allowed tools for the calling
 * transport, so a principal can never discover a tool it may not call.
 */
export function createFindToolsTool({
  getCandidates,
}: {
  getCandidates: (args: {
    principal: AuthUser;
    transport?: AiTransport;
  }) => RegisteredAiTool[] | Promise<RegisteredAiTool[]>;
}): RegisteredAiTool<FindToolsInput, FindToolsOutput> {
  return {
    name: "findTools",
    title: "Find tools",
    description:
      "Find tools by keyword. Only a small set of core tools is available at first; " +
      "use this whenever you need to read or change something and have no tool " +
      "for it yet, for example to resolve an incident, schedule maintenance or " +
      "edit a health check. Describe the action with a few keywords and it " +
      "returns the best matching tools with their descriptions. Every tool it " +
      "returns can then be called by its exact name for the rest of the " +
      "conversation.",
    effect: "read",
    core: true,
    // Discovery returns names and runs nothing, so a call may use it.
    callAssistant: true,
    input: FindToolsInputSchema,
    output: FindToolsOutputSchema,
    requiredAccessRules: [
      aiAccess.chatUse.qualifiedId,
    ],
    async execute({ input, principal, transport }) {
      const allowed = await getCandidates({ principal, transport });
      const candidates = allowed.filter(
        (tool) => tool.name !== FIND_TOOLS_TOOL_NAME,
      );
      const hits = rankTools({
        tools: candidates,
        query: input.query,
        limit: input.limit,
      });
      return {
        tools: hits.map(({ tool }) => ({
          name: tool.name,
          description: tool.description,
          effect: tool.effect,
        })),
        note:
          hits.length === 0
            ? "No tool matched. Try different or fewer keywords (for example the noun and the verb), or tell the user this is not something you can do."
            : "These tools are now available. Call the one you need by its exact name.",
      };
    },
  };
}
