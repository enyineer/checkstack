import { describe, expect, it } from "bun:test";
import type { EscalationPolicy, Page, PageTimelineEvent } from "@checkstack/oncall-common";
import {
  describeEvent,
  escalationCountdown,
  escalationLine,
  groupTimeline,
  handledBy,
  openFirst,
  positionLabel,
  statusPresentation,
  stepPlanOf,
  stepPlans,
  viaLabel,
} from "./pages.logic";

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 10, minute));
const ev = (
  id: string,
  minute: number,
  patch: Partial<PageTimelineEvent> & Pick<PageTimelineEvent, "type">,
): PageTimelineEvent => ({
  id,
  at: at(minute),
  level: null,
  cycle: null,
  user: null,
  channel: null,
  detail: null,
  ...patch,
});
const alice = { userId: "u1", name: "Alice" };

describe("statusPresentation", () => {
  it("uses the words of the glossary and is never green while it lasts", () => {
    const of = (status: Page["status"]) => statusPresentation({ status });
    expect(of("open")).toEqual({ label: "Open", glyph: "down" });
    expect(of("acknowledged").label).toBe("Being handled");
    expect(of("acknowledged").glyph).not.toBe("up");
    expect(of("resolved")).toEqual({ label: "Resolved", glyph: "neutral" });
    expect(of("expired").label).toBe("Nobody answered");
  });
});

describe("openFirst", () => {
  it("puts what waits for somebody on top and keeps the order otherwise", () => {
    const page = (id: string, status: Page["status"]) => ({ id, status }) as Page;
    expect(
      openFirst({
        pages: [page("a", "acknowledged"), page("b", "open"), page("c", "open")],
      }).map((p) => p.id),
    ).toEqual(["b", "c", "a"]);
  });
});

describe("labels", () => {
  const plan = { steps: 3, repeatCount: 0 };
  it("counts steps from one, says how many there are and mentions repeats", () => {
    expect(positionLabel({ page: { currentLevel: 1, cycle: 0 }, plan })).toBe(
      "Step 2 of 3",
    );
    expect(positionLabel({ page: { currentLevel: 1, cycle: 2 }, plan })).toBe(
      "Step 2 of 3, repeat 2",
    );
    // The policy cannot be read: no invented total.
    expect(positionLabel({ page: { currentLevel: 1, cycle: 0 } })).toBe("Step 2");
  });
  it("finds the plan of an alert, and none that contradicts it", () => {
    const plans = stepPlans({
      policies: [
        { id: "pol", repeatCount: 1, levels: [{}, {}, {}] as EscalationPolicy["levels"] },
      ],
    });
    const of = (policyId: string | null, currentLevel: number) =>
      stepPlanOf({ page: { policyId, currentLevel }, plans });
    expect(of("pol", 1)).toEqual({ steps: 3, repeatCount: 1 });
    expect(of(null, 0)).toEqual({ steps: 1, repeatCount: 0 });
    expect(of("hidden", 0)).toBeUndefined();
    expect(of("pol", 3)).toBeUndefined();
  });
  it("names the channel of an acknowledgement", () => {
    expect(viaLabel({ via: "voice" })).toBe("on a phone call");
    expect(viaLabel({ via: "other" })).toBe("via other");
    expect(viaLabel({ via: null })).toBeNull();
  });
  it("names who is handling it", () => {
    const page = {
      acknowledgedBy: alice,
      acknowledgedAt: at(1),
      acknowledgedVia: "ui",
    } as Page;
    expect(handledBy({ page })).toBe("Alice, in Checkstack");
    expect(
      handledBy({
        page: { acknowledgedBy: null, acknowledgedAt: null } as Page,
      }),
    ).toBeNull();
  });
});

describe("escalationCountdown", () => {
  const now = at(0);
  const open = (minutes: number, currentLevel = 0) => ({
    status: "open" as const,
    currentLevel,
    cycle: 0,
    nextEscalationAt: new Date(now.getTime() + minutes * 60_000),
  });
  it("counts down for an open alert", () => {
    expect(escalationCountdown({ page: open(4), now })).toBe("Next step in 4 min");
    expect(escalationCountdown({ page: open(90), now })).toBe(
      "Next step in 1 h 30 min",
    );
    expect(escalationCountdown({ page: open(120), now })).toBe("Next step in 2 h");
  });
  it("promises no next step at the last one", () => {
    const plan = { steps: 2, repeatCount: 0 };
    expect(escalationLine({ page: open(4), now, plan })).toBe(
      "Step 1 of 2. Next step in 4 min",
    );
    expect(escalationLine({ page: open(4, 1), now, plan })).toBe(
      "Step 2 of 2. Last step, ends in 4 min",
    );
    expect(
      escalationLine({ page: open(4, 1), now, plan: { steps: 2, repeatCount: 1 } }),
    ).toBe("Step 2 of 2. Starts over in 4 min");
  });
  it("says now once due, and nothing for other statuses", () => {
    expect(escalationCountdown({ page: open(-1), now })).toBe("Next step now");
    expect(
      escalationCountdown({ page: { ...open(5), status: "acknowledged" }, now }),
    ).toBeNull();
    expect(
      escalationCountdown({ page: { ...open(5), nextEscalationAt: null }, now }),
    ).toBeNull();
  });
});

describe("groupTimeline", () => {
  it("folds deliveries under their level, per person, oldest first", () => {
    const entries = groupTimeline({
      events: [
        ev("5", 5, {
          type: "delivery_failed",
          level: 0,
          cycle: 0,
          user: alice,
          channel: "Phone call",
          detail: "no number",
        }),
        ev("1", 0, { type: "opened" }),
        ev("2", 1, { type: "notified", level: 0, cycle: 0, user: alice }),
        ev("3", 2, {
          type: "delivered",
          level: 0,
          cycle: 0,
          user: alice,
          channel: "In app",
        }),
        ev("6", 15, { type: "escalated", level: 1, cycle: 0 }),
        ev("7", 15, {
          type: "notified",
          level: 1,
          cycle: 0,
          user: { userId: "u2", name: "Bob" },
        }),
      ],
    });
    expect(entries.map((e) => e.kind)).toEqual([
      "event",
      "level",
      "event",
      "level",
    ]);
    const first = entries[1]!;
    if (first.kind !== "level") throw new Error("expected a level entry");
    expect(first.title).toBe("Alerted step 1");
    expect(first.people).toHaveLength(1);
    expect(first.people[0]!.deliveries).toEqual([
      { channel: "Phone call", ok: false, detail: "no number" },
      { channel: "In app", ok: true, detail: null },
    ]);
  });
  it("keeps a repeat pass apart from the first pass", () => {
    const entries = groupTimeline({
      events: [
        ev("1", 1, { type: "notified", level: 0, cycle: 0, user: alice }),
        ev("2", 30, { type: "notified", level: 0, cycle: 1, user: alice }),
      ],
    });
    expect(entries.map((e) => (e.kind === "level" ? e.title : ""))).toEqual([
      "Alerted step 1",
      "Alerted step 1, repeat 1",
    ]);
  });
});

describe("describeEvent acknowledgement wording", () => {
  const ack = (detail: string | null) =>
    describeEvent({
      event: ev("x", 0, { type: "acknowledged", user: alice, detail }),
    });
  it("words every via value the same way as the pages list", () => {
    expect(ack("voice")).toBe("Alice acknowledged on a phone call");
    expect(ack("ui")).toBe("Alice acknowledged in Checkstack");
    expect(ack("notification")).toBe("Alice acknowledged from a notification");
    expect(ack("triage")).toBe("Alice acknowledged from Home");
    expect(ack("automation")).toBe("Alice acknowledged by an automation");
    expect(ack("external")).toBe(
      "Alice acknowledged in the other tool",
    );
  });
  it("falls back safely for unknown or missing values", () => {
    expect(ack(null)).toBe("Alice acknowledged");
    expect(ack("")).toBe("Alice acknowledged");
    expect(ack("carrier-pigeon")).toBe("Alice acknowledged");
  });
});

describe("describeEvent", () => {
  it("words every standalone event type", () => {
    const text = (type: PageTimelineEvent["type"], patch = {}) =>
      describeEvent({ event: ev("x", 0, { type, ...patch }) });
    expect(text("opened")).toBe("On-call alert opened");
    expect(text("opened", { detail: "Paged manually", user: alice })).toBe(
      "Alice alerted the people on call",
    );
    expect(text("opened", { detail: "Paged by an automation" })).toBe(
      "An automation alerted the people on call",
    );
    expect(text("escalated", { level: 1, cycle: 0 })).toBe(
      "Escalated to step 2",
    );
    expect(text("skipped_level", { level: 0 })).toContain("nobody is on call");
    expect(text("skipped_level", { level: 0, detail: "schedule-unreadable" })).toBe(
      "Step 1 passed over for now: its schedule could not be read",
    );
    expect(text("expired", { detail: "nobody-reached" })).toBe(
      "Nobody could be alerted: the alert ended",
    );
    expect(
      text("acknowledged", { user: alice, detail: "notification" }),
    ).toBe("Alice acknowledged from a notification");
    expect(text("resolved")).toBe("Resolved");
    expect(text("expired")).toContain("Nobody answered");
    expect(text("responder_assigned", { user: alice })).toBe(
      "Alice became the responder",
    );
  });

  it("words answers given on a phone call and what they caused, never the raw values", () => {
    const text = (type: PageTimelineEvent["type"], patch = {}) =>
      describeEvent({ event: ev("x", 0, { type, ...patch }) });
    expect(text("declined", { user: alice, channel: "Phone call" })).toBe(
      "Alice declined on a phone call",
    );
    expect(text("escalate_requested", { user: alice })).toBe(
      "Alice asked for the next step on a phone call",
    );
    expect(
      text("escalated", { level: 1, cycle: 0, detail: "requested", user: alice }),
    ).toBe("Escalated to step 2: Alice asked on a phone call");
    expect(text("expired", { detail: "requested", user: alice })).toBe(
      "Alice asked for the next step at the last one: the alert ended",
    );
    expect(text("expired")).toBe(
      "Nobody answered after the last step: the alert ended",
    );
  });
});
