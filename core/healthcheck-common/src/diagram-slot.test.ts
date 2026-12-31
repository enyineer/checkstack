import { describe, expect, it } from "bun:test";

import { diagramMatchesStrategy } from "./diagram-slot";

describe("diagramMatchesStrategy", () => {
  it("matches the plugin's qualified strategy id (the real ctx.strategyId shape)", () => {
    expect(
      diagramMatchesStrategy({ ctxStrategyId: "healthcheck-http.http", pluginId: "healthcheck-http" }),
    ).toBe(true);
  });

  it("does not match another plugin, even one sharing a prefix", () => {
    expect(
      diagramMatchesStrategy({ ctxStrategyId: "healthcheck-tls.tls", pluginId: "healthcheck-http" }),
    ).toBe(false);
    expect(
      diagramMatchesStrategy({
        ctxStrategyId: "healthcheck-http2.http",
        pluginId: "healthcheck-http",
      }),
    ).toBe(false);
  });

  it("narrows to one strategy when strategyId is given", () => {
    const base = { pluginId: "healthcheck-http", strategyId: "http" };
    expect(diagramMatchesStrategy({ ...base, ctxStrategyId: "healthcheck-http.http" })).toBe(true);
    expect(diagramMatchesStrategy({ ...base, ctxStrategyId: "healthcheck-http.other" })).toBe(
      false,
    );
  });

  it("never matches the bare plugin id (a check's strategyId is always qualified)", () => {
    expect(
      diagramMatchesStrategy({ ctxStrategyId: "healthcheck-http", pluginId: "healthcheck-http" }),
    ).toBe(false);
  });
});
