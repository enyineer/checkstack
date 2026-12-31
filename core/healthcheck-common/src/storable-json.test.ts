import { describe, expect, it } from "bun:test";
import { toStorableRecord, toStorableText } from "./storable-json";

describe("toStorableText", () => {
  it("removes U+0000 and keeps the rest", () => {
    expect(toStorableText("5.7.1\u0000\u0008salt\u0000")).toBe("5.7.1\u0008salt");
  });

  it("replaces a cut surrogate pair and keeps a whole one", () => {
    expect(toStorableText("ok \u{1F600}")).toBe("ok \u{1F600}");
    expect(toStorableText("cut \u{1F600}".slice(0, 5))).toBe("cut \uFFFD");
  });
});

describe("toStorableRecord", () => {
  it("cleans keys and values at any depth and leaves other types alone", () => {
    const at = new Date("2026-01-01T00:00:00Z");
    expect(
      toStorableRecord({
        "a\u0000": ["x\u0000", { b: "y\u0000", n: 1, none: null, yes: true }],
        at,
      }),
    ).toEqual({ a: ["x", { b: "y", n: 1, none: null, yes: true }], at });
  });
});
