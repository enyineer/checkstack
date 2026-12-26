import type { RegisteredAiTool } from "@checkstack/ai-backend-api";

/**
 * The tools the call assistant may use. A phone call can change nothing
 * through the assistant: the only writes a call makes are the flow's own
 * actions (acknowledge, decline, ...), taken by the interpreter, never by a
 * tool. Two independent conditions keep it that way:
 *
 * 1. `effect` must be `read` (mutate and destructive tools never appear);
 * 2. the tool's author must have OPTED IN with `callAssistant: true` (the
 *    contract's `ai.callAssistant` for a projected tool). The platform keeps no
 *    list of plugin namespaces and guesses nothing from a tool's name: the
 *    plugin that owns an operational read tool decides whether it is safe and
 *    useful to speak aloud, and a third-party plugin can opt in the same way.
 *
 * The callee's own permissions then narrow the set further (the resolver) and
 * every call is authorized as the callee (the user-scoped client).
 */
export function isCallAssistantTool({
  tool,
}: {
  tool: Pick<RegisteredAiTool, "effect" | "callAssistant">;
}): boolean {
  return tool.effect === "read" && tool.callAssistant === true;
}

/** The subset of `tools` the call assistant may use. The ONLY way tools reach it. */
export function selectCallAssistantTools<
  T extends Pick<RegisteredAiTool, "effect" | "callAssistant">,
>({ tools }: { tools: readonly T[] }): T[] {
  return tools.filter((tool) => isCallAssistantTool({ tool }));
}
