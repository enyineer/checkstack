import { describe, test, expect } from "bun:test";
import { overallStatusLabel } from "@checkstack/status-page-common";
import {
  mapHealthStatus,
  rollupStatus,
  overallBannerStatus,
  rollupSelectedEnvironments,
  statusBannerTitle,
} from "./rollup";

describe("mapHealthStatus", () => {
  test("maps the internal health enum to the public vocabulary", () => {
    expect(mapHealthStatus("healthy")).toBe("operational");
    expect(mapHealthStatus("degraded")).toBe("degraded");
    expect(mapHealthStatus("unhealthy")).toBe("major_outage");
    expect(mapHealthStatus("weird")).toBe("unknown");
  });
});

describe("rollupStatus", () => {
  test("empty -> unknown; all operational -> operational", () => {
    expect(rollupStatus([])).toBe("unknown");
    expect(rollupStatus(["operational", "operational"])).toBe("operational");
  });
  test("a major outage dominates; maintenance ranks above degraded", () => {
    expect(rollupStatus(["operational", "major_outage"])).toBe("major_outage");
    expect(rollupStatus(["degraded", "maintenance"])).toBe("maintenance");
  });
});

describe("overallBannerStatus", () => {
  test("SOME down -> partial_outage; ALL down -> major_outage", () => {
    expect(overallBannerStatus(["operational", "major_outage"])).toBe(
      "partial_outage",
    );
    expect(overallBannerStatus(["major_outage", "major_outage"])).toBe(
      "major_outage",
    );
    expect(overallBannerStatus(["major_outage", "unknown"])).toBe(
      "major_outage",
    );
  });
  test("no hard outages -> worst of the rest; empty/unknown -> unknown", () => {
    expect(overallBannerStatus(["degraded", "operational"])).toBe("degraded");
    expect(overallBannerStatus([])).toBe("unknown");
    expect(overallBannerStatus(["unknown"])).toBe("unknown");
  });
});

describe("rollupSelectedEnvironments", () => {
  const environments = {
    prod: { status: "healthy" },
    staging: { status: "unhealthy" },
    dev: { status: "degraded" },
  };
  test("considers only the selected environments (worst-wins)", () => {
    expect(
      rollupSelectedEnvironments({
        environments,
        selectedEnvironmentIds: ["prod"],
      }),
    ).toBe("operational");
    expect(
      rollupSelectedEnvironments({
        environments,
        selectedEnvironmentIds: ["prod", "staging"],
      }),
    ).toBe("major_outage");
    expect(
      rollupSelectedEnvironments({
        environments,
        selectedEnvironmentIds: ["prod", "dev"],
      }),
    ).toBe("degraded");
  });
  test("no slice in any selected env -> unknown", () => {
    expect(
      rollupSelectedEnvironments({
        environments,
        selectedEnvironmentIds: ["nonexistent"],
      }),
    ).toBe("unknown");
    expect(
      rollupSelectedEnvironments({ environments, selectedEnvironmentIds: [] }),
    ).toBe("unknown");
  });
});

describe("statusBannerTitle", () => {
  test("renders a human title", () => {
    expect(statusBannerTitle("operational")).toBe("All systems operational");
    expect(statusBannerTitle("partial_outage")).toBe("Partial outage");
    // The banner and the page header use the same words.
    expect(statusBannerTitle("major_outage")).toBe(overallStatusLabel("major_outage"));
  });
});
