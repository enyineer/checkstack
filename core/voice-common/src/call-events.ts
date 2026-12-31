import { z } from "zod";
import { CompiledCallFlowSchema } from "./call-flow";
import { CallFailureSchema } from "./call-failure";
import { AssistantDetailsSchema } from "./assistant-details";

/** What a provider is asked to call. `callId` is Checkstack's idempotency key. */
export const PlaceCallRequestSchema = z.object({
  callId: z.string().min(1).max(64),
  /** E.164 number or SIP URI. */
  to: z.string().min(3).max(320),
  locale: z.string().min(2).max(16),
  flow: CompiledCallFlowSchema,
  variables: z.record(z.string().max(100), z.string().max(500)),
});
export type PlaceCallRequest = z.infer<typeof PlaceCallRequestSchema>;

/** The lifecycle events that carry nothing but an optional note. */
const PLAIN_LIFECYCLE_EVENTS = [
  "ringing",
  "answered",
  "no_answer",
  "busy",
  "completed",
] as const;

const AtSchema = z.string().max(40);

/**
 * Why an assistant that answered gave nothing a call can use: it did not
 * understand what was said, its reply was empty or not in a usable form, it
 * claimed to have changed something, it refused, it chose an answer the step
 * does not offer, or its reply was cut off at the token limit.
 */
export const ASSISTANT_NONE_REASONS = [
  "not-understood",
  "empty",
  "unusable",
  "claimed-change",
  "refused",
  "action-not-offered",
  "cut-off",
] as const;
export type AssistantNoneReason = (typeof ASSISTANT_NONE_REASONS)[number];

/**
 * Why the assistant had no answer: it took longer than the step allows, it
 * answered with nothing that may be used (`nothing-usable` when it does not say
 * more, as on older call records), or it could not be reached (the AI
 * connection failed, is gone or is over its limit).
 */
export const UNANSWERED_REASONS = [
  "budget",
  "nothing-usable",
  "connection",
  ...ASSISTANT_NONE_REASONS,
] as const;
export type UnansweredReason = (typeof UNANSWERED_REASONS)[number];

/**
 * The call assistant's decision about a transcript: pick one of the listen
 * node's own intents (by id: the interpreter follows that intent's output and
 * ignores anything the node does not offer), speak a short answer and ask
 * again, `end` the call because the caller wants to hang up or is done (with a
 * short goodbye; it acknowledges nothing), or `unanswered`: it was asked and has nothing, so the call says so
 * and asks again.
 */
const replyDetails = {
  /** What happened while the assistant decided, for the call's timeline. */
  details: AssistantDetailsSchema.optional(),
};
export const SpeechReplySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("intent"),
    intent: z.string().min(1).max(40),
    ...replyDetails,
  }),
  z.object({
    kind: z.literal("speak"),
    text: z.string().min(1).max(600),
    /** It did not understand the words and asks or says something about that. */
    notUnderstood: z.boolean().optional(),
    ...replyDetails,
  }),
  z.object({
    kind: z.literal("end"),
    text: z.string().min(1).max(600).optional(),
    ...replyDetails,
  }),
  z.object({
    kind: z.literal("unanswered"),
    reason: z.enum(UNANSWERED_REASONS),
    ...replyDetails,
  }),
]);
export type SpeechReply = z.infer<typeof SpeechReplySchema>;

/** What a provider reports back while a call runs. */
export const CallEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.enum(PLAIN_LIFECYCLE_EVENTS),
    callId: z.string().min(1).max(64),
    at: AtSchema,
    detail: z.string().max(500).optional(),
  }),
  /** The call did not work: `failure` says whose side it is on. */
  z.object({
    type: z.literal("failed"),
    callId: z.string().min(1).max(64),
    at: AtSchema,
    failure: CallFailureSchema,
  }),
  z.object({
    type: z.literal("digits"),
    callId: z.string().min(1).max(64),
    at: AtSchema,
    stepId: z.string().min(1).max(64),
    digits: z.string().max(32),
  }),
  /** The callee did not answer the prompt of node `stepId` in time. */
  z.object({
    type: z.literal("timeout"),
    callId: z.string().min(1).max(64),
    at: AtSchema,
    stepId: z.string().min(1).max(64),
  }),
  z.object({
    type: z.literal("speech"),
    callId: z.string().min(1).max(64),
    at: AtSchema,
    stepId: z.string().min(1).max(64),
    /** What the caller said: from the platform's speech to text, or the provider's own (Twilio). */
    text: z.string().max(2000),
    confidence: z.number().min(0).max(1),
    /** What the call assistant decided about the transcript (assistant mode only). */
    reply: SpeechReplySchema.optional(),
    /** The part phrases are matched against when the turn has several parts (the latest one). */
    matchText: z.string().max(2000).optional(),
    /** How the turn went when the caller went on or spoke over the call. */
    turn: z
      .object({
        /** How often the caller went on before the answer. */
        continued: z.number().int().min(0).optional(),
        /** Model requests stopped because the caller went on. */
        stoppedRequests: z.number().int().min(0).optional(),
        falseInterruptions: z.number().int().min(0).optional(),
        /** Voice stopped interrupting the call for the rest of it (echo). */
        bargeInOff: z.boolean().optional(),
        /** The caller spoke over `said` and heard only `heard` of it. */
        cutOff: z
          .object({ said: z.string().max(2000), heard: z.string().max(2000) })
          .optional(),
      })
      .optional(),
    /** How long the caller waited, for the call's timeline. */
    timing: z
      .object({
        recognitionMs: z.number().int().min(0).optional(),
        /** How long the caller was quiet before the answer counted as finished. */
        silenceMs: z.number().int().min(0).optional(),
        answerMs: z.number().int().min(0).optional(),
      })
      .optional(),
  }),
]);
export type CallEvent = z.infer<typeof CallEventSchema>;

/** How a finished call ended, from the interpreter's point of view. */
export const CALL_OUTCOMES = [
  "acknowledge",
  /** The caller asked to send the page on to the next escalation level. */
  "escalate",
  "decline",
  "timeout",
  "hangup",
] as const;
export const CallOutcomeSchema = z.enum(CALL_OUTCOMES);
export type CallOutcome = z.infer<typeof CallOutcomeSchema>;
