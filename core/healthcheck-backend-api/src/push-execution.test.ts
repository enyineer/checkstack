import { describe, expect, it } from "bun:test";
import type { HealthCheckStrategy } from "./health-check";
import { isPushStrategy, strategyExecution } from "./push-execution";

describe("strategyExecution", () => {
  it("defaults to pull for a strategy that declares nothing", () => {
    expect(strategyExecution({ strategy: { capabilities: undefined } })).toBe("pull");
    expect(strategyExecution({ strategy: { capabilities: { satellite: true } } })).toBe("pull");
    expect(strategyExecution({ strategy: undefined })).toBe("pull");
  });

  it("reads an explicit execution mode", () => {
    expect(strategyExecution({ strategy: { capabilities: { execution: "pull" } } })).toBe("pull");
    expect(strategyExecution({ strategy: { capabilities: { execution: "push" } } })).toBe("push");
  });

  it("treats an unknown value as pull", () => {
    const odd = { capabilities: { execution: "bogus" } } as unknown as Pick<
      HealthCheckStrategy,
      "capabilities"
    >;
    expect(strategyExecution({ strategy: odd })).toBe("pull");
  });

  it("isPushStrategy is true only for push", () => {
    expect(isPushStrategy({ strategy: { capabilities: { execution: "push" } } })).toBe(true);
    expect(isPushStrategy({ strategy: { capabilities: {} } })).toBe(false);
    expect(isPushStrategy({ strategy: undefined })).toBe(false);
  });
});
