import type { z } from "zod";
import type { AiProcedureExposure, AiWriteTool } from "./types";

/** The effect one specific call has. */
export type AiCallEffect = "read" | AiWriteTool["effect"];

/**
 * The effect of ONE call. A write tool has a fixed effect, except when it
 * declares `destructiveWhen`: then some inputs of an otherwise harmless change
 * need a person's yes every time (a test run that sends a stored secret, a
 * role change that also takes access away). Every place that decides whether a
 * call may run asks this function, so the answer is the same in chat, over MCP
 * and in an unattended run.
 *
 * A check that throws counts as destructive: a call nobody could classify is
 * never the one that runs without a person.
 */
export function aiCallEffect({
  tool,
  input,
}: {
  tool: { effect: AiCallEffect; destructiveWhen?: AiWriteTool["destructiveWhen"] };
  input: unknown;
}): AiCallEffect {
  if (tool.effect !== "mutate" || !tool.destructiveWhen) return tool.effect;
  try {
    return tool.destructiveWhen(input) ? "destructive" : "mutate";
  } catch {
    return "destructive";
  }
}

/** The effect of a call to a contract procedure; undefined when it is not a tool of its own. */
export function aiExposureCallEffect({
  exposure,
  input,
}: {
  exposure: AiProcedureExposure;
  input: unknown;
}): AiCallEffect | undefined {
  return "effect" in exposure ? aiCallEffect({ tool: exposure, input }) : undefined;
}

/**
 * Builds a `destructiveWhen` check from the few input fields it looks at.
 * `schema` names only those fields; an input that does not fit it makes the
 * check throw, which {@link aiCallEffect} counts as destructive.
 */
export function whenInput<T>({
  schema,
  is,
}: {
  schema: z.ZodType<T>;
  is: (input: T) => boolean;
}): (input: unknown) => boolean {
  return (input) => is(schema.parse(input));
}
