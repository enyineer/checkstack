import { describe, expect, it } from "bun:test";
import { withSatelliteNames } from "./satellite-sync-names";

const row = (satelliteId: string) => ({
  satelliteId,
  lockfileHash: null,
  status: "ready" as const,
  errorMessage: null,
  syncedAt: null,
});

describe("withSatelliteNames", () => {
  it("resolves every name in one lookup and keeps null for a deleted satellite", async () => {
    let calls = 0;
    const result = await withSatelliteNames({
      items: [row("a"), row("b"), row("gone")],
      listSatelliteNames: async () => {
        calls += 1;
        return new Map([
          ["a", "Frankfurt"],
          ["b", "Berlin"],
        ]);
      },
    });
    expect(calls).toBe(1);
    expect(result.map((r) => r.satelliteName)).toEqual([
      "Frankfurt",
      "Berlin",
      null,
    ]);
  });

  it("does not look anything up when there are no rows", async () => {
    let calls = 0;
    const result = await withSatelliteNames({
      items: [],
      listSatelliteNames: async () => {
        calls += 1;
        return new Map();
      },
    });
    expect(calls).toBe(0);
    expect(result).toEqual([]);
  });
});
