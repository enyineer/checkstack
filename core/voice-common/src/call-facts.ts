import { ResourceIdSchema, type CallFacts } from "@checkstack/common";
import { z } from "zod";

/**
 * The ids of what a call is about (its system and its problem), as far as the
 * alert that caused it knows them. For lookups only: they are never spoken.
 */
export const CallFactsSchema = z.object({
  system: ResourceIdSchema.optional().describe(
    "The id of the system the call is about, from catalog.listSystems.",
  ),
  problem: ResourceIdSchema.optional().describe(
    "The id of the problem the call is about, from problems.listProblems.",
  ),
}) satisfies z.ZodType<CallFacts>;

/**
 * What a call without an alert is told to talk about: the same fields for trying
 * a conversation and for a test call.
 */
export const CallSampleFields = {
  variables: z
    .record(z.string().max(100), z.string().max(500))
    .describe(
      "The call variables of a sample problem, for example {\"problem.title\": \"Web shop is down\", \"system.name\": \"Web shop\"}.",
    ),
  facts: CallFactsSchema.optional().describe(
    "The ids of a real problem and its system, so the assistant reads about them the way a real call does. It reads with your own permissions. Leave it out for a made-up problem.",
  ),
};
