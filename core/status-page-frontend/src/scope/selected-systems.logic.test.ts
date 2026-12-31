import { describe, expect, it } from "bun:test";
import { selectedSystemIds } from "./selected-systems.logic";

describe("selectedSystemIds", () => {
  it("collects every system a page already references, once", () => {
    const ids = selectedSystemIds({
      blocks: [
        { config: { systemIds: ["a", "b"], excludedSystemIds: ["c"] } },
        { config: { systemId: "b" } },
        { config: { items: [{ systemId: "d" }, { systemId: "a" }] } },
        { config: { groupId: "g1" } },
      ],
    });
    expect(ids.toSorted()).toEqual(["a", "b", "c", "d"]);
  });

  it("ignores blank and malformed values", () => {
    expect(
      selectedSystemIds({
        blocks: [
          { config: { systemId: "", systemIds: [1, null, "x"], items: [null] } },
          { config: undefined },
        ],
      }),
    ).toEqual(["x"]);
  });
});
