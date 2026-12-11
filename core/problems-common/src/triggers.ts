import { z } from "zod";
import { defineHook, type Hook } from "@checkstack/common";
import {
  ProblemSeveritySchema,
  ProblemStateSchema,
  type ProblemEventType,
} from "./schemas";

/**
 * The problem lifecycle moments an automation can react to:
 *
 * - `opened`: a new problem opened (the first failure).
 * - `recovered`: the source passed again; the problem is recovering and
 *   closes after its recovery time unless it fails again. Passes while the
 *   problem is flapping do not fire it.
 * - `flapping`: a closed problem came back soon after closing.
 * - `closed`: the problem stayed healthy for its recovery (or stable) time
 *   and is over. Use this for "it is resolved".
 * - `escalated`: the severity rose (e.g. warning to critical).
 */
export const PROBLEM_TRIGGER_EVENTS = [
  "opened",
  "recovered",
  "flapping",
  "closed",
  "escalated",
] as const;

export const ProblemTriggerEventSchema = z.enum(PROBLEM_TRIGGER_EVENTS);
export type ProblemTriggerEvent = z.infer<typeof ProblemTriggerEventSchema>;

/** What every problem trigger hands an automation run (`trigger.payload`). */
export const ProblemTriggerPayloadSchema = z.object({
  event: ProblemTriggerEventSchema.describe("Which lifecycle moment fired the trigger."),
  problemId: z.string().describe("The problem's id; its page is `href`."),
  kindId: z
    .string()
    .describe("The problem kind, e.g. `healthcheck.check-failing` or `slo.breach`."),
  kindLabel: z.string().describe("The kind's name people see, e.g. \"Health check failing\"."),
  title: z.string(),
  summary: z.string().nullable(),
  severity: ProblemSeveritySchema,
  state: ProblemStateSchema.describe("The problem's state when the event was delivered."),
  systemId: z
    .string()
    .nullable()
    .describe("The catalog system the problem is about, null for platform problems."),
  environmentId: z.string().nullable(),
  /** The kind's key fields (e.g. the check and environment of a health check). */
  key: z.record(z.string(), z.unknown()),
  href: z.string().describe("The problem page path, `/problems/<id>`."),
  openedAt: z.string().describe("When the problem opened (ISO 8601)."),
  closedAt: z.string().nullable().describe("When it closed (ISO 8601), null while it is not over."),
  flapCount: z.number().int(),
  occurrence: z.number().int().describe("How many times this thing has gone wrong (1 = first)."),
  note: z.string().nullable().describe("The timeline note of the event, e.g. \"warning -> critical\"."),
});
export type ProblemTriggerPayload = z.infer<typeof ProblemTriggerPayloadSchema>;

function problemHook(event: ProblemTriggerEvent): Hook<ProblemTriggerPayload> {
  return defineHook({ id: `problems.problem.${event}`, payload: ProblemTriggerPayloadSchema });
}

/**
 * One hook per {@link ProblemTriggerEvent}, emitted by the problems outbox
 * once per lifecycle event (at least once; the outbox retries until the row
 * is delivered). Automation triggers ride them.
 */
export const problemHooks: Readonly<Record<ProblemTriggerEvent, Hook<ProblemTriggerPayload>>> = {
  opened: problemHook("opened"),
  recovered: problemHook("recovered"),
  flapping: problemHook("flapping"),
  closed: problemHook("closed"),
  escalated: problemHook("escalated"),
};

/**
 * The trigger event a timeline event maps to, or null when none fires.
 * `recovering` maps to `recovered`; the outbox only carries a `recovering`
 * row when the problem was not flapping.
 */
export function problemTriggerEventOf({
  eventType,
}: {
  eventType: ProblemEventType;
}): ProblemTriggerEvent | null {
  switch (eventType) {
    case "opened": {
      return "opened";
    }
    case "recovering": {
      return "recovered";
    }
    case "reopened": {
      return "flapping";
    }
    case "closed": {
      return "closed";
    }
    case "escalated": {
      return "escalated";
    }
    default: {
      return null;
    }
  }
}
