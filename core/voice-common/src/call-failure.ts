import { z } from "zod";

/**
 * How far a phone provider got before something went wrong, or how far a
 * connection check looked. Ordered: each stage implies the ones before it.
 *
 * - `setup`: the settings are complete and usable (and, where Checkstack speaks
 *   itself, a voice is ready).
 * - `reach`: the provider can be resolved and answers.
 * - `sign-in`: the provider accepts the sign-in.
 * - `call`: the provider accepts calls.
 */
export const PHONE_CHECK_STAGES = ["setup", "reach", "sign-in", "call"] as const;
export const PhoneCheckStageSchema = z.enum(PHONE_CHECK_STAGES);
export type PhoneCheckStage = z.infer<typeof PhoneCheckStageSchema>;

/** Longest plain message a failure carries. */
const MAX_CALL_FAILURE_MESSAGE_CHARS = 500;

const message = z.string().min(1).max(MAX_CALL_FAILURE_MESSAGE_CHARS);

/**
 * Whose side a failed call or connection check is on. Every provider must say.
 *
 * - `provider`: the phone provider (or its settings) is broken, so no call can
 *   get through. Administrators are told.
 * - `callee`: the person called: busy, declined, unreachable or an invalid
 *   number. Says nothing bad about the provider.
 * - `unknown`: cannot be told apart (a refusal that may mean one blocked
 *   destination). Counts only when it repeats across destinations.
 *
 * `message` is one plain sentence for people: it is shown on the timeline of an
 * alert and on the problem page. Never a secret.
 */
export const CallFailureSchema = z.discriminatedUnion("cause", [
  z.object({
    cause: z.literal("provider"),
    stage: PhoneCheckStageSchema,
    message,
  }),
  z.object({ cause: z.literal("callee"), message }),
  z.object({ cause: z.literal("unknown"), message }),
]);
export type CallFailure = z.infer<typeof CallFailureSchema>;
