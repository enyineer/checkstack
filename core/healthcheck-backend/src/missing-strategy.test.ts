import { describe, expect, it } from "bun:test";
import {
  buildMissingStrategyRun,
  missingStrategyMessage,
} from "./missing-strategy";

describe("buildMissingStrategyRun", () => {
  it("records an unhealthy transport failure naming the strategy", () => {
    const run = buildMissingStrategyRun({
      environmentId: null,
      strategyId: "healthcheck-tcp",
    });
    expect(run.status).toBe("unhealthy");
    expect(run.sourceLabel).toBe("Local");
    expect(run.result.message).toBe(
      missingStrategyMessage({ strategyId: "healthcheck-tcp" }),
    );
    expect(run.result.message).toContain("Strategy healthcheck-tcp is not installed");
    expect(run.result.metadata).toMatchObject({
      connected: false,
      strategyMissing: true,
      error: run.result.message,
    });
  });

  it("lands on the slice the job owns", () => {
    expect(
      buildMissingStrategyRun({ environmentId: "env-1", strategyId: "x" }).environmentId,
    ).toBe("env-1");
    expect(
      buildMissingStrategyRun({ environmentId: null, strategyId: "x" }).environmentId,
    ).toBeNull();
  });
});
