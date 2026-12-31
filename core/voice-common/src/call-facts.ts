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
