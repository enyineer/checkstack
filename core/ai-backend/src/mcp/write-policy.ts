import type { AiToolEffect } from "@checkstack/ai-common";
import type { McpWriteToolsPolicy } from "@checkstack/auth-common";

/**
 * Whether the admin's `writeTools` cap lets an MCP client use a tool with this
 * effect. Reads are always allowed; `none` stops every change, `non-destructive`
 * stops deleting and revoking, `all` leaves the decision to the principal's own
 * access rules (and the client's tool-approval prompt).
 */
export function isEffectPermittedByPolicy({
  effect,
  policy,
}: {
  effect: AiToolEffect;
  policy: McpWriteToolsPolicy;
}): boolean {
  if (effect === "read") return true;
  if (policy === "all") return true;
  if (policy === "non-destructive") return effect === "mutate";
  return false;
}

/** A refusal message for a call the policy blocks, suitable for the client. */
export function describePolicyRefusal({
  toolName,
  effect,
  policy,
}: {
  toolName: string;
  effect: AiToolEffect;
  policy: McpWriteToolsPolicy;
}): string {
  return policy === "none"
    ? `Tool "${toolName}" changes data, and an administrator has limited this MCP server to read-only tools.`
    : `Tool "${toolName}" has effect "${effect}": an administrator has limited this MCP server to non-destructive changes.`;
}
