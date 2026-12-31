import { describe, expect, it } from "bun:test";
import { collectStrategyReadiness } from "./strategy-readiness";

describe("collectStrategyReadiness", () => {
  it("reports only strategies that declare a readiness", async () => {
    const map = await collectStrategyReadiness({
      strategies: [
        { qualifiedId: "healthcheck-http.http", strategy: {} },
        {
          qualifiedId: "healthcheck-browser.browser",
          strategy: { label: "Browser", readiness: () => ({ ready: true }) },
        },
      ],
    });
    expect(map).toEqual({
      "healthcheck-browser.browser": { ready: true, label: "Browser" },
    });
  });

  it("carries the reason of a strategy that is not ready", async () => {
    const map = await collectStrategyReadiness({
      strategies: [
        {
          qualifiedId: "healthcheck-browser.browser",
          strategy: {
            label: "Browser",
            readiness: async () => ({ ready: false, code: "missing", needs: "browser", reason: "no browser here" }),
          },
        },
      ],
    });
    expect(map["healthcheck-browser.browser"]).toEqual({
      ready: false,
      reason: "no browser here",
      code: "missing",
      needs: "browser",
      label: "Browser",
    });
  });

  it("reports a readiness that throws as not ready, never as ready", async () => {
    const map = await collectStrategyReadiness({
      strategies: [
        {
          qualifiedId: "x.y",
          strategy: {
            readiness: () => {
              throw new Error("probe exploded");
            },
          },
        },
      ],
    });
    expect(map["x.y"]).toEqual({
      ready: false,
      reason: "probe exploded",
      code: "failed",
      label: "Unknown check type",
    });
  });

  it("truncates an over-long reason to what the wire accepts", async () => {
    const map = await collectStrategyReadiness({
      strategies: [
        {
          qualifiedId: "x.y",
          strategy: { readiness: () => ({ ready: false, code: "missing", needs: "browser", reason: "a".repeat(5000) }) },
        },
      ],
    });
    const verdict = map["x.y"];
    expect(verdict?.ready === false && verdict.reason.length).toBe(1000);
  });
});
