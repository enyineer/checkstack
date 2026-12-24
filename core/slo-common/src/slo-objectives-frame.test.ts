import { describe, expect, it } from "bun:test";
import { SloObjectivesQuerySchema } from "./dashboard-data-source";
import { buildSloSeriesFrame, buildSloStatusFrame, describeSloQuery, filterObjectives, objectiveLabel, snapshotRangeStart, type SloItem } from "./slo-objectives-frame";

function item({
  id,
  status,
}: {
  id: string;
  status?: Partial<SloItem["status"]>;
}): SloItem {
  return {
    objective: { id, target: 99.9, windowDays: 30 },
    status: {
      currentAvailability: 99.95,
      errorBudgetRemainingPercent: 60,
      burnRate: 0.5,
      isBreaching: false,
      hasOpenDowntime: false,
      ...status,
    },
  };
}

describe("buildSloStatusFrame", () => {
  it("emits one row per objective with percent columns", () => {
    const frame = buildSloStatusFrame({
      items: [item({ id: "a" }), item({ id: "b", status: { isBreaching: true, currentAvailability: null, burnRate: null } })],
    });
    expect(frame.columns.slice(0, 2).map((c) => [c.key, c.type])).toEqual([
      ["objective", "string"],
      ["status", "status"],
    ]);
    expect(frame.columns.find((c) => c.key === "availability")?.unit).toBe("percent");
    expect(frame.rows).toEqual([
      {
        objective: "99.9% over 30 days",
        status: "healthy",
        statusText: "On target",
        availability: 99.95,
        target: 99.9,
        budgetRemaining: 60,
        pace: "Within the allowed pace",
      },
      {
        objective: "99.9% over 30 days",
        status: "nodata",
        statusText: "No data",
        availability: null,
        target: 99.9,
        budgetRemaining: null,
        pace: "No data yet",
      },
    ]);
  });

  it("shows a missed SLO with a sign and its own word, and names the check", () => {
    const missed = item({
      id: "a",
      status: {
        isBreaching: true,
        currentAvailability: 99.5,
        errorBudgetRemainingPercent: -40,
        burnRate: 2.71,
        healthCheckConfigurationName: "Login page",
      },
    });
    const frame = buildSloStatusFrame({ items: [missed] });
    expect(frame.columns.find((c) => c.key === "status")?.labelKey).toBe("statusText");
    expect(frame.rows[0]).toMatchObject({
      objective: "99.9% over 30 days (Login page)",
      status: "degraded",
      statusText: "SLO missed",
      budgetRemaining: 0,
      pace: "Using it 2.7 times too fast",
    });
  });

  it("handles no objectives", () => {
    expect(buildSloStatusFrame({ items: [] }).rows).toEqual([]);
  });
});

describe("buildSloSeriesFrame", () => {
  const objectives = [
    {
      objectiveId: "a",
      name: "99.9% over 30 days",
      snapshots: [
        { date: new Date(Date.UTC(2026, 0, 2)), availabilityPercent: 99.5, budgetRemainingPercent: 40 },
        { date: "2026-01-01T00:00:00.000Z", availabilityPercent: 100, budgetRemainingPercent: 70 },
      ],
    },
    { objectiveId: "b", name: "99% over 7 days", snapshots: [] },
  ];

  it("emits sorted availability series per objective in percent", () => {
    const frame = buildSloSeriesFrame({ objectives, mode: "availability" });
    expect(frame.kind).toBe("timeseries");
    expect(frame.series.map((s) => [s.id, s.name, s.unit])).toEqual([
      ["a", "99.9% over 30 days", "percent"],
      ["b", "99% over 7 days", "percent"],
    ]);
    expect(frame.series[0].points).toEqual([
      { t: Date.UTC(2026, 0, 1), v: 100 },
      { t: Date.UTC(2026, 0, 2), v: 99.5 },
    ]);
    expect(frame.series[1].points).toEqual([]);
  });

  it("emits budget remaining in budget mode", () => {
    const frame = buildSloSeriesFrame({ objectives, mode: "budget" });
    expect(frame.series[0].points.map((p) => p.v)).toEqual([70, 40]);
  });
});

describe("helpers", () => {
  it("filters objectives by id ('' = all)", () => {
    const items = [item({ id: "a" }), item({ id: "b" })];
    expect(filterObjectives({ items, objectiveId: "" })).toHaveLength(2);
    expect(filterObjectives({ items, objectiveId: "b" }).map((i) => i.objective.id)).toEqual(["b"]);
  });

  it("widens the snapshot range start to its UTC day", () => {
    expect(
      snapshotRangeStart({ from: new Date(Date.UTC(2026, 0, 5, 17, 30)) }).getTime(),
    ).toBe(Date.UTC(2026, 0, 5));
  });

  it("labels objectives and describes queries", () => {
    expect(objectiveLabel({
        ...item({ id: "a" }),
        objective: { id: "a", target: 99, windowDays: 7 },
      })).toBe("99% over 7 days");
    const query = SloObjectivesQuerySchema.parse({});
    expect(query).toEqual({ mode: "status", objectiveId: "" });
    expect(describeSloQuery({ query })).toBe("Status - All SLOs");
  });
});
