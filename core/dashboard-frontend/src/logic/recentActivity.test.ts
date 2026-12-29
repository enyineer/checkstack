import { describe, expect, it } from "bun:test";
import {
  addCompletedRuns,
  buildRecentActivity,
  buildRunActivityContent,
  type CompletedRun,
} from "./recentActivity";

const run = (over: Partial<CompletedRun> = {}): CompletedRun => ({
  systemId: "s1",
  configurationId: "c1",
  receivedAt: new Date(1000),
  ...over,
});

describe("addCompletedRuns", () => {
  it("puts the newest run first and keeps one line per check and environment", () => {
    const previous = [run(), run({ configurationId: "c2" })];
    const again = run({ configurationId: "c2", receivedAt: new Date(2000) });
    const prod = run({ environmentId: "prod", receivedAt: new Date(3000) });
    expect(addCompletedRuns({ previous, added: [again, prod], limit: 5 })).toEqual([
      prod,
      again,
      run(),
    ]);
    expect(addCompletedRuns({ previous, added: [prod], limit: 1 })).toEqual([prod]);
  });
});

describe("buildRecentActivity", () => {
  const slice = { sourceId: null, runsConsidered: 1 };
  const input: Parameters<typeof buildRecentActivity>[0] = {
    runs: [
      run({ environmentId: "prod" }),
      run({ configurationId: "private" }),
      run({ systemId: "other-team" }),
      run(),
    ],
    systemNames: new Map([["s1", "Checkout"]]),
    environmentNames: new Map([["prod", "Production"]]),
    statuses: {
      s1: {
        status: "unhealthy",
        evaluatedAt: new Date(0),
        checkStatuses: [
          {
            configurationId: "c1",
            configurationName: "HTTP ping",
            status: "unhealthy",
            runsConsidered: 2,
            sliceCount: 2,
            failingSliceCount: 1,
            slices: [
              { ...slice, environmentId: null, status: "healthy" },
              { ...slice, environmentId: "prod", status: "unhealthy" },
            ],
          },
        ],
      },
    },
    limit: 8,
  };

  it("shows the status where the check ran, and no run the reads do not explain", () => {
    expect(
      buildRecentActivity(input).map(({ content, tone }) => [content, tone]),
    ).toEqual([
      ["Checkout (HTTP ping) @ Production → unhealthy", "danger"],
      ["Checkout (HTTP ping) → healthy", "success"],
    ]);
  });

  it("shows at most the limit", () => {
    expect(buildRecentActivity({ ...input, limit: 1 })).toHaveLength(1);
  });
});

describe("buildRunActivityContent", () => {
  it("includes the environment name when the run was fanned out to one", () => {
    const content = buildRunActivityContent({
      systemName: "Checkout",
      configurationName: "HTTP ping",
      status: "healthy",
      environmentName: "Production",
    });
    expect(content).toBe("Checkout (HTTP ping) @ Production → healthy");
  });

  it("omits the environment for a run that is not environment-scoped", () => {
    const content = buildRunActivityContent({
      systemName: "Checkout",
      configurationName: "HTTP ping",
      status: "healthy",
    });
    // Must match the pre-existing format exactly so env-less runs are unchanged.
    expect(content).toBe("Checkout (HTTP ping) → healthy");
  });

  it("treats an empty-string environment name as no environment", () => {
    const content = buildRunActivityContent({
      systemName: "Checkout",
      configurationName: "HTTP ping",
      status: "degraded",
      environmentName: "",
    });
    expect(content).toBe("Checkout (HTTP ping) → degraded");
  });

  it("clips an over-long environment name with an ellipsis to keep one line", () => {
    const content = buildRunActivityContent({
      systemName: "Checkout",
      configurationName: "HTTP ping",
      status: "healthy",
      environmentName: "us-east-1-production-blue-green-cluster",
    });
    expect(content).toBe(
      "Checkout (HTTP ping) @ us-east-1-production-bl… → healthy",
    );
  });

  it("leaves an environment name at the length limit untouched", () => {
    const environmentName = "production-cluster-eu-01"; // exactly 24 chars
    expect(environmentName.length).toBe(24);
    const content = buildRunActivityContent({
      systemName: "Checkout",
      configurationName: "HTTP ping",
      status: "healthy",
      environmentName,
    });
    expect(content).toBe(
      "Checkout (HTTP ping) @ production-cluster-eu-01 → healthy",
    );
  });

  it("renders each status the same way regardless of environment presence", () => {
    for (const status of ["healthy", "degraded", "unhealthy"] as const) {
      expect(
        buildRunActivityContent({
          systemName: "Sys",
          configurationName: "Cfg",
          status,
        }),
      ).toBe(`Sys (Cfg) → ${status}`);
      expect(
        buildRunActivityContent({
          systemName: "Sys",
          configurationName: "Cfg",
          status,
          environmentName: "Staging",
        }),
      ).toBe(`Sys (Cfg) @ Staging → ${status}`);
    }
  });
});
