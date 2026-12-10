import { defineHook } from "@checkstack/backend-api";
import { AiToolEffectSchema } from "@checkstack/ai-common";
import { z } from "zod";

/**
 * Status reached by a tool call when the {@link aiHooks.toolCalled} hook fires.
 */
export const AiToolCalledStatusSchema = z.enum([
  "proposed",
  "applied",
  "executed",
  "failed",
]);
export type AiToolCalledStatus = z.infer<typeof AiToolCalledStatusSchema>;

/**
 * Payload for the {@link aiHooks.toolCalled} event.
 *
 * Deliberately carries NO arguments and NO result body — only metadata. The
 * audit row (`ai_tool_calls`) stores a SHA-256 `argsHash`, never the raw args,
 * because they may carry PII or secrets (§10). Subscribers (notifications,
 * anomaly-context, etc.) react to the fact of a call, not its contents.
 */
export const AiToolCalledPayloadSchema = z.object({
  principalKind: z.enum(["user", "application"]),
  principalId: z.string(),
  transport: z.enum(["chat", "mcp", "automation"]),
  toolName: z.string(),
  effect: AiToolEffectSchema,
  status: AiToolCalledStatusSchema,
});
export type AiToolCalledPayload = z.infer<typeof AiToolCalledPayloadSchema>;

/**
 * AI platform hooks. Emitted on the shared event bus so subscribers on every
 * pod receive them (cluster-wide), independent of which pod ran the tool.
 */
export const aiHooks = {
  /** Emitted for every tool invocation (propose / apply / read). */
  toolCalled: defineHook({
    id: "ai.toolCalled",
    payload: AiToolCalledPayloadSchema,
  }),
};
