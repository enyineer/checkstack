import { z } from "zod";
import type { CacheProvider } from "@checkstack/cache-api";

/**
 * How the call assistant asks a model. A person is waiting on the line, so a
 * call asks for the least reasoning the server accepts and requires the answer
 * tool. A server that rejects either is asked with less, and what it accepted
 * is remembered, so a rejection costs one call and not every turn.
 */
export const RequestPlanSchema = z.object({
  /** `reasoning_effort` as sent; `omit` leaves the field out. */
  effort: z.enum(["none", "minimal", "omit"]),
  toolChoice: z.enum(["required", "auto"]),
});
export type RequestPlan = z.infer<typeof RequestPlanSchema>;

export const FIRST_REQUEST_PLAN: RequestPlan = {
  effort: "none",
  toolChoice: "required",
};

/** How long what a server accepted is remembered. */
export const REQUEST_PLAN_TTL_MS = 24 * 60 * 60 * 1000;

const NAMES_TOOL_CHOICE = /tool.?choice/i;
const NAMES_REASONING = /reasoning|effort|thinking/i;

const lessEffort = (effort: "none" | "minimal") =>
  effort === "none" ? "minimal" : "omit";

/**
 * The plan to try after a server rejected `plan` with `message`, or undefined
 * when there is nothing left to leave out. What the message names goes first;
 * a message that names neither loses the reasoning field and then the required
 * tool choice, which is the plainest request. At most four requests in all.
 */
export function nextRequestPlan({
  plan,
  message,
}: {
  plan: RequestPlan;
  message: string;
}): RequestPlan | undefined {
  const required = plan.toolChoice === "required";
  if (required && NAMES_TOOL_CHOICE.test(message))
    return { ...plan, toolChoice: "auto" };
  if (plan.effort !== "omit") {
    return {
      ...plan,
      effort: NAMES_REASONING.test(message) ? lessEffort(plan.effort) : "omit",
    };
  }
  return required ? { ...plan, toolChoice: "auto" } : undefined;
}

const key = ({ connectionId, model }: { connectionId: string; model: string }) =>
  `call-request-plan:${connectionId}:${model}`;

type PlanCache = Pick<CacheProvider, "get" | "set">;

/** What this connection and model accepted before, else the first plan. */
export async function readRequestPlan({
  cache,
  ...target
}: {
  cache: PlanCache | undefined;
  connectionId: string;
  model: string;
}): Promise<RequestPlan> {
  const stored = await cache
    ?.get<unknown>({ key: key(target) })
    .catch(() => {});
  return RequestPlanSchema.safeParse(stored).data ?? FIRST_REQUEST_PLAN;
}

/** Remember what was accepted. Best effort: the next call just tries again. */
export async function rememberRequestPlan({
  cache,
  plan,
  ...target
}: {
  cache: PlanCache | undefined;
  connectionId: string;
  model: string;
  plan: RequestPlan;
}): Promise<void> {
  await cache
    ?.set({ key: key(target), value: plan, ttlMs: REQUEST_PLAN_TTL_MS })
    .catch(() => {});
}
