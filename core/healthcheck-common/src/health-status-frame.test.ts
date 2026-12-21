import { describe, expect, it } from "bun:test";
import { HealthStatusQuerySchema } from "./dashboard-data-sources";
import {
  buildHealthStatusFrame,
  systemRowLabel,
  describeStatusQuery,
  type HealthStatusInput,
} from "./health-status-frame";

const response: HealthStatusInput = {
  status: "degraded",
  checkStatuses: [
    {
      configurationId: "a",
      configurationName: "API",
      status: "healthy",
      lastRunAt: new Date(1000),
      sliceCount: 2,
      failingSliceCount: 0,
    },
    {
      configurationId: "b",
      configurationName: "DB",
      status: "degraded",
      lastRunAt: new Date(5000),
      sliceCount: 3,
      failingSliceCount: 1,
    },
    {
      configurationId: "c",
      configurationName: "Never ran",
      status: "unknown",
      sliceCount: 1,
      failingSliceCount: 0,
    },
  ],
};

describe("buildHealthStatusFrame verdict", () => {
  const healthy: HealthStatusInput = {
    status: "healthy",
    checkStatuses: [
      {
        configurationId: "a",
        configurationName: "API",
        status: "healthy",
        sliceCount: 1,
        failingSliceCount: 0,
      },
    ],
  };
  const statuses = (verdict?: "down" | null) =>
    buildHealthStatusFrame({
      response: healthy,
      includeSystemRow: true,
      verdict,
    }).rows.map((row) => row.status);

  it("shows a system with healthy checks and an open major incident as down", () => {
    // System row follows the verdict; the check row stays per-check.
    expect(statuses("down")).toEqual(["unhealthy", "healthy"]);
  });

  it("keeps a minor-incident-only system (neutral verdict) and a missing verdict healthy", () => {
    expect(statuses(null)).toEqual(["healthy", "healthy"]);
    expect(statuses()).toEqual(["healthy", "healthy"]);
  });
});

describe("System row detail", () => {
  const healthyResponse: HealthStatusInput = {
    status: "healthy",
    checkStatuses: [],
  };
  const detail = ({
    base = healthyResponse,
    verdict,
    verdictReason,
  }: {
    base?: HealthStatusInput;
    verdict?: "down" | "degraded" | null;
    verdictReason?: string | null;
  }) =>
    buildHealthStatusFrame({
      response: base,
      includeSystemRow: true,
      verdict,
      verdictReason,
    }).rows[0]?.detail;

  it("names the verdict's reason when the triage verdict made the status", () => {
    expect(
      detail({ verdict: "down", verdictReason: "Open incident: Checkout outage" }),
    ).toBe("Open incident: Checkout outage");
  });

  it("keeps 'Forced by' when only a health override made the status", () => {
    const overridden: HealthStatusInput = {
      status: "unhealthy",
      checkStatuses: [],
      override: { source: "incident", reason: "Checkout outage" },
    };
    expect(detail({ base: overridden })).toBe(
      "Forced by incident: Checkout outage",
    );
    // The verdict is not worse than what the checks already report: not its doing.
    expect(
      detail({
        base: overridden,
        verdict: "degraded",
        verdictReason: "SLO: Latency",
      }),
    ).toBe("Forced by incident: Checkout outage");
  });

  it("shows no reason for a neutral verdict or a verdict-free healthy system", () => {
    expect(detail({ verdict: null, verdictReason: null })).toBeNull();
    expect(detail({})).toBeNull();
  });
});

describe("buildHealthStatusFrame", () => {
  it("leads with string + status columns for the status visualization", () => {
    const frame = buildHealthStatusFrame({ response, includeSystemRow: true });
    expect(frame.columns.slice(0, 3).map((c) => [c.key, c.type])).toEqual([
      ["check", "string"],
      ["status", "status"],
      ["lastRunAt", "time"],
    ]);
  });

  it("labels the rollup row with the system name, never the bare word System", () => {
    const named = buildHealthStatusFrame({
      response,
      includeSystemRow: true,
      systemName: "Checkout API",
    });
    expect(named.rows[0].check).toBe("Checkout API (overall)");
    const unnamed = buildHealthStatusFrame({ response, includeSystemRow: true });
    expect(unnamed.rows[0].check).toBe("Overall status");
    expect(systemRowLabel({ systemName: "  " })).toBe("Overall status");
  });

  it("prepends a System rollup row", () => {
    const frame = buildHealthStatusFrame({ response, includeSystemRow: true });
    expect(frame.rows[0]).toEqual({
      check: "Overall status",
      status: "degraded",
      lastRunAt: 5000,
      failing: 1,
      slices: 6,
      detail: null,
    });
    expect(frame.rows.map((r) => r.check)).toEqual([
      "Overall status",
      "API",
      "DB",
      "Never ran",
    ]);
  });

  it("maps check statuses and epoch-ms last runs (null when never run)", () => {
    const frame = buildHealthStatusFrame({ response, includeSystemRow: false });
    expect(frame.rows.map((r) => [r.check, r.status, r.lastRunAt])).toEqual([
      ["API", "healthy", 1000],
      ["DB", "degraded", 5000],
      ["Never ran", "unknown", null],
    ]);
  });

  it("explains an override on the System row", () => {
    const frame = buildHealthStatusFrame({
      response: {
        ...response,
        status: "unhealthy",
        override: { source: "incident", reason: "DB outage" },
      },
      includeSystemRow: true,
    });
    expect(frame.rows[0].status).toBe("unhealthy");
    expect(frame.rows[0].detail).toBe("Forced by incident: DB outage");
  });

  it("handles a system without checks", () => {
    const frame = buildHealthStatusFrame({
      response: { status: "unknown", checkStatuses: [] },
      includeSystemRow: true,
    });
    expect(frame.rows).toEqual([
      {
        check: "Overall status",
        status: "unknown",
        lastRunAt: null,
        failing: 0,
        slices: 0,
        detail: null,
      },
    ]);
    expect(
      buildHealthStatusFrame({
        response: { status: "unknown", checkStatuses: [] },
        includeSystemRow: false,
      }).rows,
    ).toEqual([]);
  });
});

describe("HealthStatusQuerySchema", () => {
  it("defaults to including the system row", () => {
    const query = HealthStatusQuerySchema.parse({});
    expect(query).toEqual({ includeSystemRow: true });
    expect(describeStatusQuery({ query })).toBe("System + check statuses");
  });
});
