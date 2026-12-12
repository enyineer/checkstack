import { describe, expect, it } from "bun:test";
import { freshnessState, newestDataUpdatedAt } from "./freshness.logic";

const t = (s: number) => new Date(s * 1000);

describe("freshnessState", () => {
  it("is paused whenever the scope is paused", () => {
    expect(
      freshnessState({
        isConnected: true,
        lastSignalAt: t(5),
        lastDataAt: t(6),
        paused: { at: t(3) },
      }),
    ).toEqual({ mode: "paused", pausedAt: t(3) });
  });

  it("is live with the newer of signal and data", () => {
    expect(
      freshnessState({
        isConnected: true,
        lastSignalAt: t(9),
        lastDataAt: t(6),
        paused: undefined,
      }),
    ).toEqual({ mode: "live", updatedAt: t(9) });
  });

  it("is stale when the socket is down", () => {
    expect(
      freshnessState({
        isConnected: false,
        lastSignalAt: undefined,
        lastDataAt: t(6),
        paused: undefined,
      }),
    ).toEqual({ mode: "stale", updatedAt: t(6) });
  });
});

describe("newestDataUpdatedAt", () => {
  it("picks the newest and ignores empty queries", () => {
    expect(
      newestDataUpdatedAt({
        queries: [{ dataUpdatedAt: 0 }, { dataUpdatedAt: 5000 }, { dataUpdatedAt: 2000 }],
      }),
    ).toEqual(t(5));
    expect(newestDataUpdatedAt({ queries: [{ dataUpdatedAt: 0 }] })).toBeUndefined();
  });
});
