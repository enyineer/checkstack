import { describe, expect, it } from "bun:test";
import { storableKey, storableRecord, storableText } from "./storable";

const LONE = "\uD83D"; // the first half of an emoji

describe("storable text", () => {
  it("replaces what PostgreSQL refuses and keeps everything else", () => {
    expect(storableText(`a\u0000b${LONE}`)).toBe("a\uFFFDb\uFFFD");
    expect(storableText("Grüße 😀\n")).toBe("Grüße 😀\n");
  });

  it("cleans nested values and keys", () => {
    const at = new Date(0);
    expect(
      storableRecord({ "k\u0000": ["a\u0000", { deep: LONE }], n: 1, no: null, at }),
    ).toEqual({ "k\uFFFD": ["a\uFFFD", { deep: "\uFFFD" }], n: 1, no: null, at });
  });

  it("cuts a key by bytes, never inside a character", () => {
    expect(storableKey({ text: "short", maxBytes: 100 })).toBe("short");
    expect(storableKey({ text: "x".repeat(200), maxBytes: 100 })).toHaveLength(100);
    const cut = storableKey({ text: "😀".repeat(100), maxBytes: 102 });
    expect(cut).toBe("😀".repeat(25));
  });
});
