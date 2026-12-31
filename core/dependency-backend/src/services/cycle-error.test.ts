import { describe, expect, it } from "bun:test";
import { DependencyCycleError } from "./cycle-error";

describe("DependencyCycleError", () => {
  it("carries the circle as data and keeps the ids out of the sentence", () => {
    const error = new DependencyCycleError({ systemIds: ["sys-a", "sys-b", "sys-a"] });
    expect(error.message).toBe("Cannot create dependency: it would form a circular chain.");
    expect(error.systemIds).toEqual(["sys-a", "sys-b", "sys-a"]);
  });
});
