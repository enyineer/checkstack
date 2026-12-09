import { describe, expect, it } from "bun:test";
import { selectWithinCap } from "./caps";

const keyOf = (row: { key: string }) => row.key;

describe("selectWithinCap", () => {
  it("keeps everything while under the cap", () => {
    const rows = [{ key: "a" }, { key: "b" }];
    expect(selectWithinCap({ rows, keyOf, existingKeys: new Set(), cap: 5 })).toEqual(rows);
  });

  it("drops new keys beyond the cap but keeps updates to stored keys", () => {
    const rows = [{ key: "stored" }, { key: "new1" }, { key: "new2" }, { key: "new3" }];
    const accepted = selectWithinCap({
      rows,
      keyOf,
      existingKeys: new Set(["stored", "other"]),
      cap: 4,
    });
    expect(accepted.map(keyOf)).toEqual(["stored", "new1", "new2"]);
  });

  it("admits nothing new when the day is already full", () => {
    const accepted = selectWithinCap({
      rows: [{ key: "x" }, { key: "stored" }],
      keyOf,
      existingKeys: new Set(["stored"]),
      cap: 1,
    });
    expect(accepted.map(keyOf)).toEqual(["stored"]);
  });
});
