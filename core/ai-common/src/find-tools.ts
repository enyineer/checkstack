import { z } from "zod";
import { AiToolEffectSchema } from "./tool";

/**
 * Wire contract for `ai.findTools`, the tool-discovery read tool. Chat and
 * headless agents start with only the core tools; they call `findTools` to
 * discover the rest (hundreds of procedures) by keyword. Every tool it returns
 * becomes callable for the rest of the conversation or run.
 */
export const FindToolsInputSchema = z.object({
  /** Keywords describing what the agent wants to do, e.g. "resolve incident". */
  query: z.string().min(1).max(200),
  /** Max tools to return (capped server-side). */
  limit: z.number().int().min(1).max(25).default(10),
});
export type FindToolsInput = z.infer<typeof FindToolsInputSchema>;

/** One discovered tool: enough to decide whether to call it. */
export const FoundToolSchema = z.object({
  /** The exact tool name to call. */
  name: z.string(),
  description: z.string(),
  effect: AiToolEffectSchema,
});
export type FoundTool = z.infer<typeof FoundToolSchema>;

export const FindToolsOutputSchema = z.object({
  tools: z.array(FoundToolSchema),
  /** Model-facing guidance on what to do next. */
  note: z.string(),
});
export type FindToolsOutput = z.infer<typeof FindToolsOutputSchema>;
