import { describe, expect, it } from "bun:test";
import type { MaintenanceWithSystems } from "@checkstack/maintenance-common";
import {
  MAINTENANCE_LOOKAHEAD_MS,
  createMaintenanceTimelineProvider,
  deriveMaintenanceTimelines,
} from "./triage-timeline";

const NOW = new Date("2026-12-08T12:00:00Z");
const window = {
  from: new Date("2026-12-08T06:00:00Z"),
  to: new Date("2026-12-08T12:00:00Z"),
  buckets: 6,
};

const maintenance = (
  over: Partial<MaintenanceWithSystems>,
): MaintenanceWithSystems =>
  ({
    id: "m1",
    title: "Upgrade",
    status: "completed",
    startAt: new Date("2026-12-08T07:30:00Z"),
    endAt: new Date("2026-12-08T08:30:00Z"),
    systemIds: ["s1"],
    ...over,
  }) as MaintenanceWithSystems;

describe("deriveMaintenanceTimelines", () => {
  it("hatches every bucket a window overlaps and leaves the rest unknown", () => {
    const out = deriveMaintenanceTimelines({
      maintenancesBySystem: { s1: [maintenance({})] },
      window,
      now: NOW,
    });
    expect(out.s1?.buckets.map((b) => b.status)).toEqual([
      null,
      "maintenance",
      "maintenance",
      null,
      null,
      null,
    ]);
    expect(out.s1?.buckets[1]?.explains).toBe(true);
    expect(out.s1?.nextMaintenanceAt).toBeNull();
  });

  it("ignores cancelled windows", () => {
    const out = deriveMaintenanceTimelines({
      maintenancesBySystem: { s1: [maintenance({ status: "cancelled" })] },
      window,
      now: NOW,
    });
    expect(out.s1?.buckets.every((b) => b.status === null)).toBe(true);
  });

  it("reports the soonest scheduled start within a day", () => {
    const soon = new Date(NOW.getTime() + 2 * 3_600_000);
    const later = new Date(NOW.getTime() + 5 * 3_600_000);
    const tooLate = new Date(NOW.getTime() + MAINTENANCE_LOOKAHEAD_MS + 1);
    const out = deriveMaintenanceTimelines({
      maintenancesBySystem: {
        s1: [
          maintenance({ status: "scheduled", startAt: later, endAt: new Date(later.getTime() + 1) }),
          maintenance({ status: "scheduled", startAt: soon, endAt: new Date(soon.getTime() + 1) }),
        ],
        s2: [maintenance({ status: "scheduled", startAt: tooLate, endAt: new Date(tooLate.getTime() + 1) })],
      },
      window,
      now: NOW,
    });
    expect(out.s1?.nextMaintenanceAt).toBe(soon.toISOString());
    expect(out.s2?.nextMaintenanceAt).toBeNull();
  });
});

describe("maintenanceEndsAt", () => {
  it("is the end of the window in progress, so the wall can say how long is left", () => {
    const ends = new Date("2026-12-08T13:00:00Z");
    const out = deriveMaintenanceTimelines({
      maintenancesBySystem: {
        s1: [
          maintenance({
            status: "in_progress",
            startAt: new Date("2026-12-08T11:00:00Z"),
            endAt: ends,
          }),
        ],
        s2: [maintenance({ status: "completed" })],
      },
      window,
      now: NOW,
    });
    expect(out.s1?.maintenanceEndsAt).toBe(ends.toISOString());
    expect(out.s2?.maintenanceEndsAt).toBeNull();
  });
});

describe("createMaintenanceTimelineProvider", () => {
  it("reads windows from the window start to a day ahead", async () => {
    const calls: Array<{ from: Date; to: Date; systemIds: string[] }> = [];
    const provider = createMaintenanceTimelineProvider({
      service: {
        getMaintenanceWindowsForRange: async (args) => {
          calls.push(args);
          return {};
        },
      },
    });
    expect(provider.resourceType).toBe("catalog.system");
    await provider.readTimelines({ systemIds: ["s1"], window, environmentId: null, now: NOW });
    expect(calls[0]?.from).toEqual(window.from);
    expect(calls[0]?.to.getTime()).toBe(NOW.getTime() + MAINTENANCE_LOOKAHEAD_MS);
  });
});
