import type { Trigger } from "@checkstack/automation-common";

export type ParsedEventPayload =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; error: string };

/** Parse the textarea of the event check: a JSON object, nothing else. */
export function parseEventPayloadText({
  text,
}: {
  text: string;
}): ParsedEventPayload {
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, error: "The payload must be a JSON object." };
    }
    return { ok: true, payload: value as Record<string, unknown> };
  } catch {
    return { ok: false, error: "That is not valid JSON." };
  }
}

/** One step of an outcome trigger's gate, as the event check lists it. */
export interface OutcomeCheckStep {
  label: string;
  passed: boolean | undefined;
  detail: string;
}

/** The shape of `EventCheckTrigger.outcome` this view reads (all optional). */
export interface OutcomeCheckLike {
  behavior: "each" | "first" | "all";
  member?: { name?: string; instanceId: string; inTarget: boolean; reason: string };
  edge?: {
    before?: boolean;
    after?: boolean;
    verdict: "rising" | "falling" | "unchanged" | "matched" | "not-matched" | "unknown";
  };
  aggregate?: { holding: number; total: number; met: boolean; latched: boolean };
}

const EDGE_TEXT: Record<NonNullable<OutcomeCheckLike["edge"]>["verdict"], { text: string; passed: boolean | undefined }> = {
  rising: { text: "Starts to hold with this change.", passed: true },
  matched: { text: "The event matches the outcome.", passed: true },
  falling: { text: "Stops holding with this change.", passed: false },
  unchanged: { text: "Did not change with this event.", passed: false },
  "not-matched": { text: "The event does not match the outcome.", passed: false },
  unknown: { text: "Could not tell from this event.", passed: undefined },
};

/**
 * The outcome gate as ordered steps: Target -> Outcome edge -> Behaviour.
 * Filter and conditions follow in the generic explanation items.
 */
export function outcomeCheckSteps(check: OutcomeCheckLike): OutcomeCheckStep[] {
  const steps: OutcomeCheckStep[] = [];
  if (check.member) {
    const who = check.member.name ?? check.member.instanceId;
    steps.push({
      label: "Target",
      passed: check.member.inTarget,
      detail: `${who}: ${check.member.reason}`,
    });
  }
  if (check.edge) {
    const edge = EDGE_TEXT[check.edge.verdict];
    steps.push({ label: "Outcome", passed: edge.passed, detail: edge.text });
  }
  if (check.behavior === "each") {
    steps.push({ label: "Trigger when", passed: undefined, detail: "Each: fires per member." });
  } else if (check.aggregate) {
    const { holding, total, met, latched } = check.aggregate;
    const rule = check.behavior === "first" ? "at least 1" : `all ${total}`;
    let detail = `${holding} of ${total} hold; needs ${rule}.`;
    if (met && latched) detail += " Already fired; re-arms when no longer met.";
    steps.push({
      label: `Trigger when: ${check.behavior === "first" ? "First" : "All"}`,
      passed: met && !latched,
      detail,
    });
  }
  return steps;
}

/** An outcome trigger "check as member" can start from. */
export interface MemberCheckTrigger {
  triggerId: string;
  event: string;
  target: NonNullable<Trigger["target"]>;
}

/**
 * The triggers that can be checked as a member: outcome triggers (they carry
 * a target) with an id the check can name.
 */
export function memberCheckTriggers(triggers: readonly Trigger[]): MemberCheckTrigger[] {
  return triggers.flatMap((trigger) =>
    trigger.id && trigger.target
      ? [{ triggerId: trigger.id, event: trigger.event, target: trigger.target }]
      : [],
  );
}

/** What the event check asks the backend: a member, a payload, or the default event. */
export type EventCheckSubject =
  | { kind: "default" }
  | { kind: "payload"; payload: Record<string, unknown> }
  | { kind: "member"; triggerId: string; systemId: string };

/** The `checkEvent` input for a subject. A member overrides payload / run. */
export function checkEventInput({
  automationId,
  runId,
  subject,
}: {
  automationId: string;
  runId?: string;
  subject: EventCheckSubject;
}): {
  automationId: string;
  runId?: string;
  triggerId?: string;
  payload?: Record<string, unknown>;
  member?: { systemId: string };
} {
  if (subject.kind === "member") {
    return {
      automationId,
      triggerId: subject.triggerId,
      member: { systemId: subject.systemId },
    };
  }
  return {
    automationId,
    runId,
    payload: subject.kind === "payload" ? subject.payload : undefined,
  };
}
