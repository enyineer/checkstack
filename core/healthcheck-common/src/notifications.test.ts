import { describe, expect, it } from "bun:test";
import { healthProblemCollapseKey } from "./notifications";

/**
 * Every message of one health-check problem (opened, escalated, flapping,
 * recovered) shares one collapse key, so it merges into one card and one
 * external-channel thread.
 */
describe("healthProblemCollapseKey", () => {
  it("scopes a problem to `<plugin>.check-problem.<problemId>`", () => {
    expect(healthProblemCollapseKey("p-1")).toBe("healthcheck.check-problem.p-1");
  });

  it("produces distinct keys per problem", () => {
    expect(healthProblemCollapseKey("p-1")).not.toBe(healthProblemCollapseKey("p-2"));
  });
});
