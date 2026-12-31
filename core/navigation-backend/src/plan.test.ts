import { describe, expect, it } from "bun:test";
import { planReorder, planStar, selectRecentToPrune } from "./plan";

describe("planStar", () => {
  it("appends a new key after the highest position", () => {
    expect(
      planStar({
        existing: [
          { key: "a", position: 0 },
          { key: "b", position: 4 },
        ],
        key: "c",
        limit: 10,
      }),
    ).toEqual({ action: "insert", position: 5 });
  });

  it("starts at position 0 for the first star", () => {
    expect(planStar({ existing: [], key: "a", limit: 10 })).toEqual({
      action: "insert",
      position: 0,
    });
  });

  it("is idempotent: an existing key is updated in place", () => {
    expect(
      planStar({ existing: [{ key: "a", position: 3 }], key: "a", limit: 1 }),
    ).toEqual({ action: "update" });
  });

  it("rejects a new key once the limit is reached", () => {
    expect(
      planStar({
        existing: [
          { key: "a", position: 0 },
          { key: "b", position: 1 },
        ],
        key: "c",
        limit: 2,
      }),
    ).toEqual({ action: "reject" });
  });
});

describe("planReorder", () => {
  const owned = [
    { key: "a", position: 0 },
    { key: "b", position: 1 },
    { key: "c", position: 2 },
  ];

  it("assigns positions in the requested order and returns only changes", () => {
    expect(planReorder({ owned, keys: ["c", "a", "b"] })).toEqual([
      { key: "c", position: 0 },
      { key: "a", position: 1 },
      { key: "b", position: 2 },
    ]);
    expect(planReorder({ owned, keys: ["a", "b", "c"] })).toEqual([]);
  });

  it("ignores keys the user does not own and duplicates", () => {
    expect(planReorder({ owned, keys: ["x", "b", "b", "a", "y"] })).toEqual([
      { key: "b", position: 0 },
      { key: "a", position: 1 },
    ]);
  });

  it("keeps owned keys that were left out after the listed ones", () => {
    expect(planReorder({ owned, keys: ["c"] })).toEqual([
      { key: "c", position: 0 },
      { key: "a", position: 1 },
      { key: "b", position: 2 },
    ]);
  });
});

describe("selectRecentToPrune", () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes));

  it("keeps everything at or under the limit", () => {
    expect(
      selectRecentToPrune({
        rows: [{ key: "a", visitedAt: at(1) }],
        limit: 1,
      }),
    ).toEqual([]);
  });

  it("prunes the oldest beyond the limit", () => {
    expect(
      selectRecentToPrune({
        rows: [
          { key: "old", visitedAt: at(1) },
          { key: "new", visitedAt: at(3) },
          { key: "mid", visitedAt: at(2) },
          { key: "oldest", visitedAt: at(0) },
        ],
        limit: 2,
      }).toSorted(),
    ).toEqual(["old", "oldest"]);
  });
});
