import { describe, expect, it } from "bun:test";
import { isContentHashedFileName } from "./content-hashed-file";

describe("isContentHashedFileName", () => {
  it("accepts Vite/Rolldown hashed names", () => {
    expect(isContentHashedFileName({ fileName: "index-DxQ3k1aB.js" })).toBe(true);
    expect(isContentHashedFileName({ fileName: "Inter.4a8c1f02.woff2" })).toBe(true);
    expect(isContentHashedFileName({ fileName: "a.js-CpD8j2uD.js" })).toBe(true);
  });
  it("rejects un-hashed names, including plain lowercase words", () => {
    expect(isContentHashedFileName({ fileName: "remoteEntry.js" })).toBe(false);
    expect(isContentHashedFileName({ fileName: "mf-manifest.json" })).toBe(false);
    expect(isContentHashedFileName({ fileName: "favicon.svg" })).toBe(false);
  });
});
