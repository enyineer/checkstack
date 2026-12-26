import type { AiToolEffect } from "@checkstack/ai-common";
import type { McpWriteToolsPolicy } from "@checkstack/auth-common";

/**
 * Whether the effective write level lets an MCP client use a tool with this
 * effect. The level is `min(connection choice, admin ceiling)`. Reads are
 * always allowed; `none` stops every change, `non-destructive` stops deleting
 * and revoking, `all` leaves the decision to the principal's own access rules
 * (and the client's tool-approval prompt).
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
    ? `Tool "${toolName}" changes data, and this MCP connection is limited to read-only tools.`
    : `Tool "${toolName}" has effect "${effect}": this MCP connection is limited to non-destructive changes.`;
}
