import { describe, expect, it } from "bun:test";
import { readStrategyReadiness } from "./strategy-readiness";

describe("readStrategyReadiness", () => {
  it("a strategy without a check is ready", async () => {
    expect(await readStrategyReadiness({ strategy: {} })).toEqual({ ready: true });
  });

  it("passes a sync or async verdict through", async () => {
    expect(
      await readStrategyReadiness({ strategy: { readiness: () => ({ ready: false, reason: "no browser" }) } }),
    ).toEqual({ ready: false, reason: "no browser" });
    expect(await readStrategyReadiness({ strategy: { readiness: async () => ({ ready: true }) } })).toEqual({
      ready: true,
    });
  });

  it("a check that throws is NOT ready, with the error as the reason", async () => {
    expect(
      await readStrategyReadiness({
        strategy: {
          readiness: () => {
            throw new Error("probe exploded");
          },
        },
      }),
    ).toEqual({ ready: false, reason: "probe exploded" });
  });
});
