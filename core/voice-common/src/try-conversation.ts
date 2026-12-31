import { z } from "zod";
import { AssistantDetailsSchema } from "./assistant-details";
import { CallOutcomeSchema } from "./call-events";
import { CallFactsSchema } from "./call-facts";
import { FlowGraphSchema, FlowLanguageSchema } from "./call-flow";

/**
 * Trying a `listen` step's conversation without a phone call: the caller's
 * words go in as text, what the call would say comes back. Nothing is stored,
 * so the conversation travels with the request as `state`.
 */

const Count = z.number().int().min(0);

/** Where the tried conversation stands. Returned by each turn; send it back unchanged. */
export const TryConversationStateSchema = z.object({
  status: z.enum(["idle", "waiting", "done"]),
  stepId: z.string().max(64).optional(),
  visits: z.record(z.string().max(64), Count),
  answers: z.record(z.string().max(64), Count).optional(),
  followedUp: z.boolean().optional(),
  unanswered: Count.optional(),
  history: z
    .array(
      z.object({
        speaker: z.enum(["call", "caller", "assistant"]),
        text: z.string().max(600),
      }),
    )
    .max(30)
    .optional(),
  composed: z.record(z.string().max(64), z.string().max(1000)),
  outcome: CallOutcomeSchema.optional(),
});
export type TryConversationState = z.infer<typeof TryConversationStateSchema>;

export const TryConversationInputSchema = z.object({
  graph: FlowGraphSchema.describe("The (draft) flow graph."),
  stepId: z
    .string()
    .min(1)
    .max(64)
    .describe(
      "The id of a listen step in assistant mode (mode `assistant`) of the graph.",
    ),
  language: FlowLanguageSchema.optional().describe(
    "The language of the flow (default en).",
  ),
  variables: z
    .record(z.string().max(100), z.string().max(500))
    .describe(
      "The call variables of a sample problem, for example {\"problem.title\": \"Web shop is down\", \"system.name\": \"Web shop\"}.",
    ),
  facts: CallFactsSchema.optional().describe(
    "The ids of a real problem and its system, so the assistant reads about them the way a real call does. Leave it out for a made-up problem.",
  ),
  transcript: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .optional()
    .describe(
      'What the person says, for example "What else is affected?". Leave it out to start and hear what the call says first.',
    ),
  state: TryConversationStateSchema.optional().describe(
    "The state the previous turn returned. Leave it out to start a new conversation.",
  ),
});
export type TryConversationInput = z.infer<typeof TryConversationInputSchema>;

export const TryConversationOutputSchema = z.object({
  state: TryConversationStateSchema,
  /** What the call says now, in order. Empty when it just listens. */
  said: z.array(z.string().max(2000)).max(20),
  /** How the words were handled; absent on the starting turn. */
  handled: z
    .enum(["answered", "chose", "no-answer", "phrase-match", "not-heard"])
    .optional(),
  /** The answer of the step that was chosen. */
  chosen: z.string().max(60).optional(),
  /** Why there was no answer, or why the assistant did not take part. */
  reason: z.string().max(600).optional(),
  details: AssistantDetailsSchema.optional(),
  /** The conversation is over: the flow went on past this step's question. */
  ended: z.boolean(),
});
export type TryConversationOutput = z.infer<typeof TryConversationOutputSchema>;
