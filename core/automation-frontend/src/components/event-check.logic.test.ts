import { describe, expect, it } from "bun:test";
import {
  checkEventInput,
  memberCheckTriggers,
  parseEventPayloadText,
} from "./event-check.logic";

describe("parseEventPayloadText", () => {
  it("accepts a JSON object only", () => {
    expect(parseEventPayloadText({ text: '{"a":1}' })).toEqual({ ok: true, payload: { a: 1 } });
    expect(parseEventPayloadText({ text: "[1]" }).ok).toBe(false);
    expect(parseEventPayloadText({ text: "nope" }).ok).toBe(false);
  });
});

describe("check as member", () => {
  it("offers only outcome triggers with an id", () => {
    expect(
      memberCheckTriggers([
        { event: "incident.created", id: "opened" },
        { event: "healthcheck.system_becomes_unhealthy", id: "down", target: { groups: ["g"] } },
        { event: "healthcheck.system_recovers", target: { systems: ["s"] } },
      ]),
    ).toEqual([
      { triggerId: "down", event: "healthcheck.system_becomes_unhealthy", target: { groups: ["g"] } },
    ]);
  });

  it("builds the checkEvent input: a member overrides run and payload", () => {
    expect(
      checkEventInput({
        automationId: "a",
        runId: "r",
        subject: { kind: "member", triggerId: "down", systemId: "s1" },
      }),
    ).toEqual({ automationId: "a", triggerId: "down", member: { systemId: "s1" } });
    expect(
      checkEventInput({ automationId: "a", runId: "r", subject: { kind: "payload", payload: { x: 1 } } }),
    ).toEqual({ automationId: "a", runId: "r", payload: { x: 1 } });
    expect(checkEventInput({ automationId: "a", subject: { kind: "default" } })).toEqual({
      automationId: "a",
      runId: undefined,
      payload: undefined,
    });
  });
});
