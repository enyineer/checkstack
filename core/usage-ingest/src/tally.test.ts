import { describe, expect, it } from "bun:test";
import { MAX_TALLY_KEYS, OTHER_KEY, Tally } from "./tally";

describe("Tally", () => {
  it("counts every installation once per key", () => {
    const tally = new Tally();
    for (const installation of [0, 0, 9, 700]) tally.add({ key: "a", amount: 2, installation });
    tally.add({ key: "b", amount: 0, installation: 1 });
    expect(tally.entries.get("a")?.total).toBe(8);
    expect(tally.entries.get("a")?.installations.size).toBe(3);
    expect(tally.entries.has("b")).toBe(false);
    expect(tally.other).toBeNull();
  });

  it("stays small and keeps the common keys when one sender makes up keys", () => {
    const tally = new Tally(10);
    let made = 0;
    // The made-up keys come first and in between.
    while (made < 9) tally.add({ key: `made-up.${made++}`, installation: 100 });
    for (let installation = 0; installation < 20; installation++) {
      tally.add({ key: `made-up.${made++}`, installation: 100 });
      tally.add({ key: "catalog.systems", installation });
      expect(tally.entries.size).toBeLessThanOrEqual(10);
    }
    const common = tally.entries.get("catalog.systems");
    expect(common?.installations.size).toBeGreaterThanOrEqual(5);
    // Nothing is lost.
    const sum = [...tally.totals().values()].reduce((a, b) => a + b, 0);
    expect(sum).toBe(made + 20);
  });

  it("counts new keys as other once the common keys fill it", () => {
    const tally = new Tally(4);
    for (const key of ["a", "b", "c", "d"]) {
      for (let installation = 0; installation < 5; installation++) tally.add({ key, installation });
    }
    tally.add({ key: "e", installation: 8 });
    tally.add({ key: "f", installation: 8 });
    tally.add({ key: "a", installation: 9 });
    expect([...tally.entries.keys()]).toEqual(["a", "b", "c", "d"]);
    expect(tally.entries.get("a")?.total).toBe(6);
    expect(tally.other?.installations.size).toBe(1);
    expect(tally.totals().get(OTHER_KEY)).toBe(2);
  });

  it("lists more keys than the largest report has", () => {
    expect(MAX_TALLY_KEYS).toBeGreaterThanOrEqual(1000);
  });
});
