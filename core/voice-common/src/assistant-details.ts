import { z } from "zod";

/**
 * What really happened in one turn of the call assistant, for the engineer who
 * reads a call's timeline or tries a conversation. Additive and optional
 * everywhere it is stored, so older call records still parse.
 *
 * Every text in it is UNTRUSTED (the model's output, a provider's error
 * message): render it as plain text only. Credentials are removed before it is
 * stored.
 */

/** Longest text of one field (model text, answer arguments, an error). */
export const MAX_DETAIL_TEXT_CHARS = 1500;
export const MAX_DETAIL_ERROR_CHARS = 500;
export const MAX_DETAIL_REQUESTS = 8;
export const MAX_DETAIL_TOOLS = 12;
export const MAX_DETAIL_DROPS = 6;

const Ms = z.number().int().min(0);
const ErrorText = z.string().max(MAX_DETAIL_ERROR_CHARS);
const LongText = z.string().max(MAX_DETAIL_TEXT_CHARS);
const Tokens = z.number().int().min(0).optional();

/** One request to the AI model. */
export const AssistantRequestDetailSchema = z.object({
  ms: Ms.describe("How long the request took, or has been running."),
  /** True when the request had not finished when the turn ended. */
  running: z.boolean().optional(),
  finishReason: z.string().max(40).optional(),
  inputTokens: Tokens,
  outputTokens: Tokens,
  reasoningTokens: Tokens.describe(
    "Output tokens the model spent on hidden reasoning, when the server says.",
  ),
  error: z
    .object({
      message: ErrorText,
      status: z.number().int().optional().describe("HTTP status."),
    })
    .optional(),
  /** Plain text the model wrote beside (or instead of) its answer. */
  text: LongText.optional(),
  /** The arguments the model handed over with the answer tool, as JSON. */
  answer: LongText.optional(),
});
export type AssistantRequestDetail = z.infer<
  typeof AssistantRequestDetailSchema
>;

/** One lookup tool the model called. `ok` is absent while it was still running. */
export const AssistantToolDetailSchema = z.object({
  name: z.string().max(100),
  ok: z.boolean().optional(),
  ms: Ms,
  error: ErrorText.optional(),
  /** True when it was read before the model was asked, not because it asked. */
  beforeAnswer: z.boolean().optional(),
});
export type AssistantToolDetail = z.infer<typeof AssistantToolDetailSchema>;

/** A reply that was not said, and the rule that dropped it. */
export const AssistantDropDetailSchema = z.object({
  rule: z.string().max(100),
  /** The part of the reply the rule matched. */
  match: z.string().max(200).optional(),
});
export type AssistantDropDetail = z.infer<typeof AssistantDropDetailSchema>;

export const ASSISTANT_PROBLEM_KINDS = [
  "request",
  "timeout",
  "connection",
  "spend-cap",
  "tool-budget",
  "setup",
  "time-limit",
] as const;

/** Why the turn failed as a whole. */
export const AssistantProblemSchema = z.object({
  kind: z.enum(ASSISTANT_PROBLEM_KINDS),
  message: ErrorText,
  status: z.number().int().optional(),
});
export type AssistantProblem = z.infer<typeof AssistantProblemSchema>;

export const AssistantDetailsSchema = z.object({
  connection: z
    .object({
      name: z.string().max(200).optional(),
      model: z.string().max(200).optional(),
    })
    .optional(),
  totalMs: Ms,
  requests: z.array(AssistantRequestDetailSchema).max(MAX_DETAIL_REQUESTS),
  tools: z.array(AssistantToolDetailSchema).max(MAX_DETAIL_TOOLS),
  dropped: z.array(AssistantDropDetailSchema).max(MAX_DETAIL_DROPS),
  problem: AssistantProblemSchema.optional(),
  /** True when texts were left out to keep the call record small. */
  truncated: z.boolean().optional(),
});
export type AssistantDetails = z.infer<typeof AssistantDetailsSchema>;

/** Cut a text to `max` characters, marking the cut. */
export function clipText({ text, max }: { text: string; max: number }): string {
  return text.length <= max ? text : `${text.slice(0, max - 3)}...`;
}

/** The details without the model's texts: what is left when the record is full. */
export function withoutModelTexts({
  details,
}: {
  details: AssistantDetails;
}): AssistantDetails {
  return {
    ...details,
    requests: details.requests.map(
      ({ text: _text, answer: _answer, ...rest }) => rest,
    ),
    dropped: details.dropped.map(({ rule }) => ({ rule })),
    truncated: true,
  };
}
