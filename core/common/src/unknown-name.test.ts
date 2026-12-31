import { describe, expect, it } from "bun:test";
import { isMissingName, unknownName } from "./unknown-name";

describe("unknownName", () => {
  it("names the kind of record", () => {
    expect(unknownName({ thing: "environment" })).toBe("Unknown environment");
  });

  it("recognizes the neutral words and a raw id as no name", () => {
    expect(isMissingName({ name: "Unknown system", id: "s1", thing: "system" })).toBe(true);
    expect(isMissingName({ name: "s1", id: "s1", thing: "system" })).toBe(true);
    expect(isMissingName({ name: "Checkout", id: "s1", thing: "system" })).toBe(false);
  });
});
