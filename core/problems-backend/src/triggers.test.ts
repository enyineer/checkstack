import { describe, expect, it } from "bun:test";
import {
  PROBLEM_TRIGGER_EVENTS,
  ProblemEventTypeSchema,
  ProblemTriggerPayloadSchema,
  problemHooks,
  problemTriggerEventOf,
} from "@checkstack/problems-common";
import { buildProblemTriggerPayload } from "./outbox";
import { carriesToOutbox, LINK_HOOK_EVENT_TYPES } from "./store";

const problem = {
  id: "p-1",
  kindId: "healthcheck.check-failing",
  key: { configurationId: "cfg-1", systemId: "sys-1", environmentId: null },
  title: "Login page failing",
  summary: "503 from /login",
  severity: "critical" as const,
  state: "closed" as const,
  systemId: "sys-1",
  environmentId: null,
  openedAt: new Date("2026-06-01T09:00:00Z"),
  closedAt: new Date("2026-06-01T09:30:00Z"),
  flapCount: 0,
  flapStartedAt: null,
  occurrence: 2,
  evidenceAtOpen: {},
  evidenceLatest: {},
  evidenceVersion: 1,
  story: { headline: { key: "problems.story.default-headline", default: "x" }, findings: [], links: [] },
  keyVersion: 1,
  evidenceAtClose: {},
  href: "/problems/p-1",
};

describe("problem automation triggers", () => {
  it("maps exactly the trigger events from the timeline", () => {
    const mapped = Object.fromEntries(
      ProblemEventTypeSchema.options.map((eventType) => [eventType, problemTriggerEventOf({ eventType })]),
    );
    expect(mapped).toEqual({
      opened: "opened",
      failing: null,
      recovering: "recovered",
      relapsed: null,
      reopened: "flapping",
      escalated: "escalated",
      deescalated: null,
      closed: "resolved",
      muted: null,
      unmuted: "unmuted",
      linked: null,
      unlinked: null,
      responder: null,
    });
    // Every trigger event is reachable from some timeline event.
    expect(new Set(Object.values(mapped).filter(Boolean))).toEqual(new Set(PROBLEM_TRIGGER_EVENTS));
  });

  it("has one hook per event, namespaced under problems", () => {
    expect(Object.keys(problemHooks).toSorted()).toEqual([...PROBLEM_TRIGGER_EVENTS].toSorted());
    // Hook ids are past tense; the persisted trigger event `flapping` is announced as `flapped`.
    const segment = (event: string) => (event === "flapping" ? "flapped" : event);
    for (const event of PROBLEM_TRIGGER_EVENTS) {
      expect(problemHooks[event].id).toBe(`problems.problem.${segment(event)}`);
    }
    // The renamed hook keeps its original id as an alias, so queued deliveries drain.
    expect(problemHooks.flapping.legacyIds).toEqual(["problems.problem.flapping"]);
    expect(problemHooks.flapping.queueId).toBe("problems.problem.flapping");
    // `resolved` was `closed` (matching incident wording): same pattern.
    expect(problemHooks.resolved.id).toBe("problems.problem.resolved");
    expect(problemHooks.resolved.legacyIds).toEqual(["problems.problem.closed"]);
    expect(problemHooks.resolved.queueId).toBe("problems.problem.closed");
  });

  it("carries a recovering event to the outbox only when the problem is plainly recovering", () => {
    expect(carriesToOutbox({ type: "recovering", stateAfter: "recovering" })).toBe(true);
    expect(carriesToOutbox({ type: "recovering", stateAfter: "flapping" })).toBe(false);
    expect(carriesToOutbox({ type: "opened", stateAfter: "open" })).toBe(true);
    expect(carriesToOutbox({ type: "relapsed", stateAfter: "open" })).toBe(false);
    // Linked incidents do not hear about recovering (their timeline is unchanged).
    expect(LINK_HOOK_EVENT_TYPES.has("recovering")).toBe(false);
  });

  it("builds a payload that satisfies the trigger's schema", () => {
    const payload = buildProblemTriggerPayload({
      event: "resolved",
      problem,
      kindLabel: "Health check failing",
      note: "Recovered",
    });
    expect(ProblemTriggerPayloadSchema.parse(payload)).toEqual(payload);
    expect(payload).toMatchObject({
      event: "resolved",
      problemId: "p-1",
      kindLabel: "Health check failing",
      openedAt: "2026-06-01T09:00:00.000Z",
      closedAt: "2026-06-01T09:30:00.000Z",
      occurrence: 2,
      note: "Recovered",
    });
  });
});
