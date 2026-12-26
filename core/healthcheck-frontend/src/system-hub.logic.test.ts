import { describe, expect, it } from "bun:test";
import {
  addHealthCheckHref,
  checksTabState,
  overviewCheckRows,
  type HubCheck,
} from "./system-hub.logic";

const check = ({
  id,
  status,
  paused = false,
  recentRuns = [{}],
}: {
  id: string;
  status: HubCheck["status"];
  paused?: boolean;
  recentRuns?: HubCheck["recentRuns"];
}): HubCheck => ({
  configurationId: id,
  configurationName: id,
  status,
  paused,
  recentRuns,
});

describe("checksTabState", () => {
  it("counts active non-healthy checks as problems; paused ones never", () => {
    expect(
      checksTabState({
        checks: [
          check({ id: "a", status: "healthy" }),
          check({ id: "b", status: "unhealthy" }),
          check({ id: "c", status: "degraded", paused: true }),
        ],
        loading: false,
      }),
    ).toEqual({ visible: true, count: 3, problemCount: 1, loading: false });
  });

  it("is hidden without checks", () => {
    expect(checksTabState({ checks: undefined, loading: true }).visible).toBe(
      false,
    );
  });
});

describe("overviewCheckRows", () => {
  it("orders worst first, then by name, and reports the hidden rest", () => {
    const { rows, hidden } = overviewCheckRows({
      checks: [
        check({ id: "z-up", status: "healthy" }),
        check({ id: "paused", status: "unhealthy", paused: true }),
        check({ id: "b-down", status: "unhealthy" }),
        check({ id: "a-degraded", status: "degraded" }),
      ],
      limit: 3,
    });
    expect(rows.map((row) => [row.id, row.status])).toEqual([
      ["b-down", "down"],
      ["a-degraded", "degraded"],
      ["paused", "paused"],
    ]);
    expect(hidden).toBe(1);
  });

  it("shows a check that never ran as no data, not as up", () => {
    const { rows } = overviewCheckRows({
      checks: [
        check({ id: "up", status: "healthy" }),
        check({ id: "new", status: "healthy", recentRuns: [] }),
        check({ id: "new-paused", status: "healthy", paused: true, recentRuns: [] }),
      ],
      limit: 3,
    });
    expect(rows.map((row) => [row.id, row.status])).toEqual([
      ["new", "nodata"],
      ["new-paused", "paused"],
      ["up", "up"],
    ]);
  });
});

describe("addHealthCheckHref", () => {
  it("pre-assigns the new check to the system", () => {
    expect(addHealthCheckHref({ systemId: "s1" })).toBe(
      "/health-checks/new?system=s1",
    );
  });
});
