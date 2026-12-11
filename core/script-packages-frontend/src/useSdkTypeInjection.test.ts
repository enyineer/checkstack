import { beforeEach, describe, expect, it } from "bun:test";
import { loadSdkTypesOnce, resetSdkTypesCache } from "./useSdkTypeInjection";

const files = [{ path: "file:///node_modules/@checkstack/sdk/index.d.ts", content: "export {};" }];

// Regression (final UX critique M13): every editor on the page fetched the
// same immutable SDK types bundle (4x on the health-check editor).
describe("loadSdkTypesOnce", () => {
  beforeEach(() => resetSdkTypesCache());

  it("fetches a bundle once for every concurrent and later caller", async () => {
    let calls = 0;
    const fetchJson = async () => {
      calls += 1;
      return { ok: true, json: async () => ({ files }) };
    };
    const results = await Promise.all([
      loadSdkTypesOnce({ path: "/sdk-types/1", fetchJson }),
      loadSdkTypesOnce({ path: "/sdk-types/1", fetchJson }),
    ]);
    await loadSdkTypesOnce({ path: "/sdk-types/1", fetchJson });
    expect(calls).toBe(1);
    expect(results[0]).toEqual(files);
  });

  it("retries after a failed fetch", async () => {
    let calls = 0;
    const failing = async () => {
      calls += 1;
      return { ok: false, json: async () => ({}) };
    };
    await expect(loadSdkTypesOnce({ path: "/sdk-types/2", fetchJson: failing })).rejects.toThrow();
    await expect(loadSdkTypesOnce({ path: "/sdk-types/2", fetchJson: failing })).rejects.toThrow();
    expect(calls).toBe(2);
  });
});
