import { describe, expect, it } from "bun:test";
import { aiExposureCallEffect } from "@checkstack/common";
import { healthCheckContract } from "./rpc-contract";

const exposure = healthCheckContract.testNow["~orpc"].meta.ai;

function effectOf(input: Record<string, unknown>) {
  if (!exposure) throw new Error("testNow has no ai exposure");
  return aiExposureCallEffect({ exposure, input });
}

describe("healthcheck.testNow as a tool", () => {
  it("is a change, not a read: the draft names the address", () => {
    expect(
      effectOf({
        strategyId: "http",
        config: {},
        collectors: [{ config: { url: "https://shop.example.test/health" } }],
      }),
    ).toBe("mutate");
  });

  it("always needs a person when the draft uses a stored secret", () => {
    expect(effectOf({ config: { password: "${{ secrets.DB }}" } })).toBe("destructive");
    expect(
      effectOf({
        config: {},
        collectors: [{ config: { headers: [{ value: "Bearer ${{ secrets.API }}" }] } }],
      }),
    ).toBe("destructive");
    expect(
      effectOf({ config: {}, collectors: [{ config: { secretEnv: { K: "DB" } } }] }),
    ).toBe("destructive");
  });

  it("always needs a person when the draft runs a script", () => {
    expect(
      effectOf({ config: {}, collectors: [{ config: { script: "export default 1" } }] }),
    ).toBe("destructive");
    expect(
      effectOf({
        config: {},
        collectors: [{ config: { steps: [{ type: "script", code: "return 1" }] } }],
      }),
    ).toBe("destructive");
  });
});
