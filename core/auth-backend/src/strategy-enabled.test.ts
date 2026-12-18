import { describe, expect, it, mock } from "bun:test";
import { getStrategyEnabled, setStrategyEnabled } from "./strategy-enabled";

describe("getStrategyEnabled", () => {
  const configWith = (stored: { enabled: boolean } | undefined) => ({
    get: mock(async () => stored),
  });

  it("follows the admin's stored choice", async () => {
    expect(
      await getStrategyEnabled({
        strategy: { id: "x", defaultEnabled: true },
        configService: configWith({ enabled: false }) as never,
      }),
    ).toBe(false);
  });

  it("on a fresh install uses the declared default, never the id", async () => {
    expect(
      await getStrategyEnabled({
        strategy: { id: "credential" },
        configService: configWith(undefined) as never,
      }),
    ).toBe(false);
    expect(
      await getStrategyEnabled({
        strategy: { id: "acme.pw", defaultEnabled: true },
        configService: configWith(undefined) as never,
      }),
    ).toBe(true);
  });
});

describe("setStrategyEnabled", () => {
  it("stores the flag in the strategy's meta config", async () => {
    const set = mock(async (_args: unknown) => {});
    await setStrategyEnabled({
      strategyId: "acme.pw",
      enabled: true,
      configService: { set } as never,
    });
    expect(set).toHaveBeenCalledTimes(1);
    expect(set.mock.calls[0]?.[0]).toMatchObject({
      id: "acme.pw.meta",
      data: { enabled: true },
    });
  });
});
