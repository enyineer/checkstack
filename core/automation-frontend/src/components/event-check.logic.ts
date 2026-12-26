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
      return { ok: false, error: "This must be a JSON object, in curly brackets." };
    }
    return { ok: true, payload: value as Record<string, unknown> };
  } catch {
    return { ok: false, error: "That is not valid JSON." };
  }
}

/** A trigger that can be checked for one of its systems. */
export interface MemberCheckTrigger {
  triggerId: string;
  event: string;
  target: NonNullable<Trigger["target"]>;
}

/**
 * The triggers that can be checked for one system: those that name their
 * systems, with an id the check can use.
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
