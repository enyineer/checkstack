import { defineHook } from "@checkstack/common";
import { AiToolEffectSchema, pluginMetadata } from "@checkstack/ai-common";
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

/**
 * Payload for the {@link aiHooks.toolCalled} event.
 *
 * Deliberately carries NO arguments and NO result body: only metadata. The
 * audit row (`ai_tool_calls`) stores a SHA-256 `argsHash`, never the raw args,
 * because they may carry PII or secrets. Subscribers (notifications,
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

/**
 * AI platform hooks. Emitted on the shared event bus so subscribers on every
 * pod receive them (cluster-wide), independent of which pod ran the tool.
 */
export const aiHooks = {
  /** Emitted for every tool invocation (propose / apply / read). */
  toolCalled: defineHook({
    plugin: pluginMetadata,
    id: "tool.called",
    legacyIds: ["ai.toolCalled"],
    version: 1,
    description: "An AI tool was called.",
    payload: AiToolCalledPayloadSchema,
    // The audit log records the call itself, and nobody awaits the emit.
    bestEffort: true,
  }),
};
