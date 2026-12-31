import { describe, expect, it } from "bun:test";
import type { StoredAck, StoredSnooze } from "./aggregate";
import { deriveFollowUpTasks } from "./follow-ups";

const NOW = new Date("2026-12-07T12:00:00Z");

const ack = (overrides: Partial<StoredAck> = {}): StoredAck => ({
  byUserId: "me",
  byName: "Me",
  at: "2026-12-07T11:00:00Z",
  note: null,
  fingerprint: "f",
  ...overrides,
});
const snooze = (until: string): StoredSnooze => ({ until, fingerprint: "f" });

const describeSystem = (id: string) => ({ name: id.toUpperCase(), href: `/s/${id}` });

describe("deriveFollowUpTasks", () => {
  it("merges an ack and a snooze of one system into one task", () => {
    const tasks = deriveFollowUpTasks({
      userId: "me",
      acks: new Map([["a", ack()]]),
      snoozes: new Map([["a", snooze("2026-12-07T13:00:00Z")]]),
      systemIds: null,
      describe: describeSystem,
      now: NOW,
    });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      kind: "triage.follow-up",
      title: "Follow up on A",
      detail: "You acknowledged and snoozed it",
      dueAt: "2026-12-07T13:00:00Z",
      href: "/s/a",
    });
  });

  it("ignores other people's acks and expired snoozes", () => {
    const tasks = deriveFollowUpTasks({
      userId: "me",
      acks: new Map([["a", ack({ byUserId: "other" })]]),
      snoozes: new Map([["b", snooze("2026-12-07T11:59:00Z")]]),
      systemIds: null,
      describe: describeSystem,
      now: NOW,
    });
    expect(tasks).toEqual([]);
  });

  it("restricts to the scope and drops systems the directory does not know", () => {
    const tasks = deriveFollowUpTasks({
      userId: "me",
      acks: new Map([
        ["a", ack({ note: "on it" })],
        ["b", ack()],
        ["gone", ack()],
      ]),
      snoozes: new Map(),
      systemIds: new Set(["a", "gone"]),
      describe: (id) => (id === "gone" ? undefined : describeSystem(id)),
      now: NOW,
    });
    expect(tasks.map((t) => [t.systemId, t.detail])).toEqual([
      ["a", "You acknowledged it: on it"],
    ]);
  });

  it("sorts snoozes by return time before acknowledgements by name", () => {
    const tasks = deriveFollowUpTasks({
      userId: "me",
      acks: new Map([["b", ack()]]),
      snoozes: new Map([
        ["c", snooze("2026-12-07T15:00:00Z")],
        ["a", snooze("2026-12-07T13:00:00Z")],
      ]),
      systemIds: null,
      describe: describeSystem,
      now: NOW,
    });
    expect(tasks.map((t) => t.systemId)).toEqual(["a", "c", "b"]);
  });
});
