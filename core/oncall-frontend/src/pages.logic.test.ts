import { describe, expect, it } from "bun:test";
import type { Page, PageTimelineEvent } from "@checkstack/oncall-common";
import {
  acknowledgementLine,
  describeEvent,
  escalationCountdown,
  groupTimeline,
  positionLabel,
  statusPresentation,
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
  it("is loud only for an open page", () => {
    expect(statusPresentation({ status: "open" }).tone).toBe("attention");
    expect(statusPresentation({ status: "acknowledged" }).tone).toBe("ok");
    expect(statusPresentation({ status: "resolved" }).tone).toBe("neutral");
    expect(statusPresentation({ status: "expired" }).tone).toBe("bad");
  });
});

describe("labels", () => {
  it("counts levels from one and mentions repeats", () => {
    expect(positionLabel({ page: { currentLevel: 0, cycle: 0 } })).toBe(
      "Level 1",
    );
    expect(positionLabel({ page: { currentLevel: 1, cycle: 2 } })).toBe(
      "Level 2, repeat 2",
    );
  });
  it("names the channel of an acknowledgement", () => {
    expect(viaLabel({ via: "voice" })).toBe("on a phone call");
    expect(viaLabel({ via: "other" })).toBe("via other");
    expect(viaLabel({ via: null })).toBeNull();
  });
  it("words the acknowledgement", () => {
    const page = {
      acknowledgedBy: alice,
      acknowledgedAt: at(1),
      acknowledgedVia: "ui",
    } as Page;
    expect(acknowledgementLine({ page })).toBe(
      "Acknowledged by Alice in Checkstack",
    );
    expect(
      acknowledgementLine({
        page: { acknowledgedBy: null, acknowledgedAt: null } as Page,
      }),
    ).toBeNull();
  });
});

describe("escalationCountdown", () => {
  const now = at(0);
  const open = (minutes: number) => ({
    status: "open" as const,
    nextEscalationAt: new Date(now.getTime() + minutes * 60_000),
  });
  it("counts down for an open page", () => {
    expect(escalationCountdown({ page: open(4), now })).toBe(
      "Escalates in 4 min",
    );
    expect(escalationCountdown({ page: open(90), now })).toBe(
      "Escalates in 1 h 30 min",
    );
    expect(escalationCountdown({ page: open(120), now })).toBe(
      "Escalates in 2 h",
    );
  });
  it("says now once due, and nothing for other statuses", () => {
    expect(escalationCountdown({ page: open(-1), now })).toBe("Escalating now");
    expect(
      escalationCountdown({
        page: { status: "acknowledged", nextEscalationAt: at(5) },
        now,
      }),
    ).toBeNull();
    expect(
      escalationCountdown({
        page: { status: "open", nextEscalationAt: null },
        now,
      }),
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
    expect(first.title).toBe("Notified level 1");
    expect(first.people).toHaveLength(1);
    expect(first.people[0]!.deliveries).toEqual([
      { channel: "In app", ok: true, detail: null },
      { channel: "Phone call", ok: false, detail: "no number" },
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
      "Notified level 1",
      "Notified level 1, repeat 1",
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
      "Alice acknowledged from the external incident system",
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
    expect(text("opened")).toBe("Page opened");
    expect(text("escalated", { level: 1, cycle: 0 })).toBe(
      "Escalated to level 2",
    );
    expect(text("skipped_level", { level: 0 })).toContain("nobody is on call");
    expect(
      text("acknowledged", { user: alice, detail: "notification" }),
    ).toBe("Alice acknowledged from a notification");
    expect(text("resolved")).toBe("Page resolved");
    expect(text("expired")).toContain("expired");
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
      "Alice asked to escalate on a phone call",
    );
    expect(
      text("escalated", { level: 1, cycle: 0, detail: "requested", user: alice }),
    ).toBe("Escalated to level 2: Alice asked on a phone call");
    expect(text("expired", { detail: "requested", user: alice })).toBe(
      "Alice asked to escalate at the last level: the page expired",
    );
    expect(text("expired")).toBe(
      "Nobody answered after the last level: the page expired",
    );
  });
});
