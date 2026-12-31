import { describe, expect, test } from "bun:test";
import { LANES, lanesFor, needsOldSeed, PATHS } from "../core/e2e/upgrade/paths.ts";

/** core/e2e is not part of the unit run, so the logic of the upgrade test is tested here. */
describe("lanes", () => {
  test("every path is in exactly one lane, so a run of all paths runs each once", () => {
    expect(LANES.flat().toSorted()).toEqual([...PATHS].toSorted());
  });

  test("a subset runs only the lanes and paths chosen", () => {
    expect(lanesFor({ paths: ["history", "direct"] })).toEqual([["direct"], ["history"]]);
    expect(lanesFor({ paths: ["new-satellite", "history"] })).toEqual([["new-satellite", "history"]]);
    expect(lanesFor({ paths: [] })).toEqual([]);
  });

  test("only candidate-fresh runs without data of the old release", () => {
    for (const path of PATHS) {
      expect({ path, seeds: needsOldSeed({ lane: [path] }) }).toEqual({ path, seeds: path !== "candidate-fresh" });
    }
  });
});
