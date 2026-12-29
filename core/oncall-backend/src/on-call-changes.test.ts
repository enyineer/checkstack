import { describe, expect, test } from "bun:test";
import { OnCallChangeDetector, onCallFingerprint } from "./on-call-changes";

describe("onCallFingerprint", () => {
  test("is order and duplicate insensitive", () => {
    expect(onCallFingerprint({ userKeys: ["b", "a", "a"] })).toBe(
      onCallFingerprint({ userKeys: ["a", "b"] }),
    );
    expect(onCallFingerprint({ userKeys: [] })).toBe("");
  });
});

/** An in-memory baseline with the same compare-and-set contract as the table. */
function memoryStore() {
  const rows = new Map<string, { fingerprint: string; userIds: string[] }>();
  return {
    rows,
    async getOnCallState({ scheduleId }: { scheduleId: string }) {
      return rows.get(scheduleId);
    },
    async pruneOnCallState({ keepScheduleIds }: { keepScheduleIds: string[] }) {
      for (const id of [...rows.keys()])
        if (!keepScheduleIds.includes(id)) rows.delete(id);
    },
    async advanceOnCallState({
      scheduleId,
      fingerprint,
      userIds,
      previous,
      onChanged,
    }: {
      scheduleId: string;
      fingerprint: string;
      userIds: string[];
      previous: { fingerprint: string } | undefined;
      onChanged?: (args: { tx: never }) => Promise<void>;
    }) {
      const stored = rows.get(scheduleId);
      if (!previous) {
        if (stored) return "same" as const;
        rows.set(scheduleId, { fingerprint, userIds });
        return "first" as const;
      }
      if (previous.fingerprint === fingerprint) return "same" as const;
      if (stored?.fingerprint !== previous.fingerprint) return "same" as const;
      rows.set(scheduleId, { fingerprint, userIds });
      try {
        await onChanged?.({ tx: {} as never });
      } catch (error) {
        rows.set(scheduleId, stored);
        throw error;
      }
      return "changed" as const;
    },
  };
}

function detectorFor({ who }: { who: { current: string[] } }) {
  const store = memoryStore();
  const emitted: unknown[] = [];
  const schedule = { id: "sch", name: "Primary", providerId: "native" };
  const now = new Date("2026-01-01T12:00:00Z");
  const detector = new OnCallChangeDetector({
    service: {
      listAllAttachments: async () => [
        {
          id: "a",
          targetKind: "system",
          targetId: "sys-1",
          scheduleId: "sch",
          policyId: null,
        },
      ],
      listSchedulesByIds: async () => [schedule],
    } as never,
    resolver: {
      shiftsOf: async () => ({
        shifts: who.current.map((userId) => ({
          userId,
          start: new Date(now.getTime() - 3_600_000),
          end: new Date(now.getTime() + 3_600_000),
        })),
        people: new Map(
          who.current.map((id) => [id, { userId: id, name: id.toUpperCase() }]),
        ),
      }),
    } as never,
    directory: {
      userNames: async ({ ids }: { ids: string[] }) =>
        new Map(ids.map((id) => [id, id.toUpperCase()])),
      groupMembership: async () => new Map(),
      systemIdsOfTeams: async () => [],
    } as never,
    store: store as never,
    emit: async (_hook, payload) => {
      emitted.push(payload);
    },
    now: () => now,
  });
  return { detector, emitted, store };
}

describe("OnCallChangeDetector", () => {
  test("the first check records a baseline and emits nothing", async () => {
    const { detector, emitted } = detectorFor({ who: { current: ["alice"] } });
    expect(await detector.detect()).toEqual([]);
    expect(emitted).toEqual([]);
  });

  test("a handoff emits exactly once with who was and is on call", async () => {
    const who = { current: ["alice"] };
    const { detector, emitted } = detectorFor({ who });
    await detector.detect();
    who.current = ["bob"];
    expect(await detector.detect()).toEqual(["sch"]);
    expect(await detector.detect()).toEqual([]); // same state again: nothing
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({
      scheduleId: "sch",
      previousUserIds: ["alice"],
      currentUserIds: ["bob"],
      systemIds: ["sys-1"],
    });
  });

  test("two pods racing on one change: only the compare-and-set winner emits", async () => {
    const who = { current: ["alice"] };
    const { detector, emitted } = detectorFor({ who });
    await detector.detect();
    who.current = ["bob"];
    const results = await Promise.all([detector.detect(), detector.detect()]);
    expect(results.flat()).toEqual(["sch"]);
    expect(emitted).toHaveLength(1);
  });

  test("a schedule that cannot be read changes nothing and does not throw", async () => {
    const store = memoryStore();
    const detector = new OnCallChangeDetector({
      service: {
        listAllAttachments: async () => [
          {
            id: "a",
            targetKind: "system",
            targetId: "s",
            scheduleId: "x",
            policyId: null,
          },
        ],
        listSchedulesByIds: async () => [
          { id: "x", name: "X", providerId: "gone" },
        ],
      } as never,
      resolver: {
        shiftsOf: async () => {
          throw new Error("provider missing");
        },
      } as never,
      directory: {} as never,
      store: store as never,
      emit: async () => {
        throw new Error("must not emit");
      },
    });
    expect(await detector.detect()).toEqual([]);
  });
});

describe("baselines of unattached schedules", () => {
  test("a full pass forgets schedules that are no longer attached", async () => {
    const { detector, store } = detectorFor({ who: { current: ["alice"] } });
    store.rows.set("gone", { fingerprint: "x", userIds: [] });
    await detector.detect();
    expect(store.rows.has("gone")).toBe(false);
    expect(store.rows.has("sch")).toBe(true);
  });
});
