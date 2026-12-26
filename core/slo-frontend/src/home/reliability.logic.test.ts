import { describe, expect, it } from "bun:test";
import {
  burnDirection,
  burnWords,
  nextMaintenance,
  rankHomeSlos,
  recurringText,
  reliabilitySummary,
  topRecurring,
  type HomeSloInput,
} from "./reliability.logic";

const slo = ({
  id,
  systemId = "s1",
  remaining,
  burn = 1,
  breaching = false,
  availability = 99.9 as number | null,
}: {
  id: string;
  systemId?: string;
  remaining: number;
  burn?: number | null;
  breaching?: boolean;
  availability?: number | null;
}): HomeSloInput => ({
  objective: { id, systemId, target: 99.9, windowDays: 28 },
  status: {
    isBreaching: breaching,
    hasOpenDowntime: false,
    errorBudgetRemainingPercent: remaining,
    currentAvailability: availability,
    burnRate: burn,
  },
});

const names = new Map([
  ["s1", "checkout"],
  ["s2", "api"],
]);

describe("burnDirection", () => {
  it("reads the burn rate against the allowed pace", () => {
    expect(burnDirection({ burnRate: 2.4 })).toBe("faster");
    expect(burnDirection({ burnRate: 0.4 })).toBe("slower");
    expect(burnDirection({ burnRate: 1 })).toBe("steady");
    expect(burnDirection({ burnRate: null })).toBeNull();
  });
});

describe("rankHomeSlos", () => {
  it("sorts by remaining budget, least first, no data last", () => {
    const { rows, missed, atRisk } = rankHomeSlos({
      objectives: [
        slo({ id: "ok", remaining: 80 }),
        slo({ id: "none", remaining: 100, availability: null, burn: null }),
        slo({ id: "low", systemId: "s2", remaining: 12 }),
        slo({ id: "bad", remaining: 0, breaching: true }),
      ],
      systemNames: names,
    });
    expect(rows.map((row) => row.objectiveId)).toEqual(["bad", "low", "ok", "none"]);
    expect(missed).toBe(1);
    expect(atRisk).toBe(1);
    expect(rows[1].systemName).toBe("api");
    expect(rows[0].targetText).toBe("99.9% over 28 days");
  });

  it("shows at most 5 and counts the rest", () => {
    const objectives = Array.from({ length: 8 }, (_, index) =>
      slo({ id: `o${index}`, remaining: 90 - index }),
    );
    const result = rankHomeSlos({ objectives, systemNames: names });
    expect(result.rows).toHaveLength(5);
    expect(result.more).toBe(3);
    expect(result.total).toBe(8);
    expect(result.rows[0].objectiveId).toBe("o7");
  });

  it("names a system it cannot resolve instead of hiding the row", () => {
    const { rows } = rankHomeSlos({
      objectives: [slo({ id: "x", systemId: "gone", remaining: 5 })],
      systemNames: names,
    });
    expect(rows[0].systemName).toBe("Unknown system");
  });
});

describe("recurring", () => {
  const items = [
    { key: "a", title: "checkout-db latency", opens: 5, lastOpenedAt: "2026-06-01T10:00:00Z", href: "/p/a" },
    { key: "b", title: "api 5xx", opens: 5, lastOpenedAt: "2026-06-01T11:00:00Z", href: "/p/b" },
    { key: "c", title: "queue lag", opens: 3, lastOpenedAt: "2026-06-01T12:00:00Z", href: "/p/c" },
    { key: "d", title: "disk", opens: 4, lastOpenedAt: "2026-06-01T09:00:00Z", href: "/p/d" },
  ];

  it("formats the line", () => {
    expect(recurringText({ item: items[0] })).toBe("Opened 5x · checkout-db latency");
  });

  it("keeps the top 3 by opens, then recency", () => {
    expect(topRecurring({ items }).map((item) => item.key)).toEqual(["b", "a", "d"]);
  });
});

describe("nextMaintenance", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  const window = (
    id: string,
    startIn: number,
    over: Partial<Parameters<typeof nextMaintenance>[0]["windows"][number]> = {},
  ) => ({
    id,
    title: `Window ${id}`,
    status: "scheduled" as const,
    startAt: at(startIn),
    endAt: at(startIn + 60),
    ...over,
  });

  it("returns the next two, de-duplicated, soonest first", () => {
    const result = nextMaintenance({
      windows: [window("late", 600), window("soon", 120), window("soon", 120), window("mid", 300)],
      now,
    });
    expect(result.rows.map((item) => item.id)).toEqual(["soon", "mid"]);
    expect(result.rows[0].whenText).toBe("in 2 h");
    expect(result.total).toBe(3);
  });

  it("rounds like the task list above it: 1 h 50 min ahead is in 2 h", () => {
    const { rows } = nextMaintenance({ windows: [window("soon", 110)], now });
    expect(rows[0].whenText).toBe("in 2 h");
  });

  it("skips finished, cancelled and completed windows and marks a running one", () => {
    const result = nextMaintenance({
      windows: [
        window("past", -300),
        window("cancelled", 60, { status: "cancelled" }),
        window("done", 60, { status: "completed" }),
        window("running", -10, { status: "in_progress" }),
      ],
      now,
    });
    expect(result.rows).toEqual([
      { id: "running", title: "Window running", active: true, whenText: "now" },
    ]);
  });
});

describe("reliabilitySummary", () => {
  it("joins the non-zero parts", () => {
    expect(reliabilitySummary({ missed: 0, atRisk: 1, sloTotal: 4, recurring: 2, maintenance: 0 })).toBe(
      "1 SLO at risk · 2 recurring",
    );
    expect(reliabilitySummary({ missed: 0, atRisk: 3, sloTotal: 4, recurring: 0, maintenance: 1 })).toBe(
      "3 SLOs at risk · 1 maintenance window",
    );
  });
  it("says missed for a missed SLO, never at risk", () => {
    expect(
      reliabilitySummary({ missed: 2, atRisk: 1, sloTotal: 4, recurring: 0, maintenance: 2 }),
    ).toBe("2 SLOs missed · 1 SLO at risk · 2 maintenance windows");
  });
  it("says on target when SLOs exist and nothing is wrong, empty when nothing at all", () => {
    expect(reliabilitySummary({ missed: 0, atRisk: 0, sloTotal: 4, recurring: 0, maintenance: 0 })).toBe("4 SLOs on target");
    expect(reliabilitySummary({ missed: 0, atRisk: 0, sloTotal: 0, recurring: 0, maintenance: 0 })).toBe("");
  });
});

describe("burnWords", () => {
  it("says the burn rate in words, not only an arrow", () => {
    expect(burnWords({ direction: "faster", burnRateText: "2.7x" })).toBe("2.7x too fast");
    expect(burnWords({ direction: "slower", burnRateText: "0.4x" })).toBe("Within pace");
    expect(burnWords({ direction: "steady", burnRateText: "1.0x" })).toBe("Within pace");
    expect(burnWords({ direction: null, burnRateText: "-" })).toBe("No data");
  });
});
