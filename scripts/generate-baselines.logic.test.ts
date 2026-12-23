import { describe, expect, it } from "bun:test";
import { addNewIds, addNewKeys } from "./generate-baselines.logic";

describe("records of persisted ids", () => {
  it("only grow: a removed id stays, so the test that compares them still fails", () => {
    expect(addNewIds({ recorded: ["a", "c"], current: ["b", "c"] })).toEqual({
      next: ["a", "b", "c"],
      added: ["b"],
    });
  });

  it("never take over a changed value", () => {
    expect(addNewKeys({ recorded: { a: 1 }, current: { a: 2, b: 3 } })).toEqual({
      next: { a: 1, b: 3 },
      added: ["b"],
    });
  });
});
