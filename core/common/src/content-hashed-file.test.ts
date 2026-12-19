import { describe, expect, it } from "bun:test";
import { isContentHashedFileName } from "./content-hashed-file";

describe("isContentHashedFileName", () => {
  it("accepts Vite/Rolldown hashed names", () => {
    expect(isContentHashedFileName({ fileName: "index-DxQ3k1aB.js" })).toBe(true);
    expect(isContentHashedFileName({ fileName: "Inter.4a8c1f02.woff2" })).toBe(true);
    expect(isContentHashedFileName({ fileName: "a.js-CpD8j2uD.js" })).toBe(true);
  });
  it("accepts every shape of Vite's 8-character base64url hash", () => {
    // Regression: `IncidentEditorPage-gsnfmvkv` (an all-lowercase hash) was
    // rejected, which intermittently failed the frontend build.
    expect(isContentHashedFileName({ fileName: "IncidentEditorPage-gsnfmvkv.js" })).toBe(true);
    expect(isContentHashedFileName({ fileName: "Page-abcdefgh.css" })).toBe(true);
    // Mixed case, digit-only, hex, and the url-safe punctuation.
    expect(isContentHashedFileName({ fileName: "index-DxQ3k1aB.js" })).toBe(true);
    expect(isContentHashedFileName({ fileName: "chunk-12345678.js" })).toBe(true);
    expect(isContentHashedFileName({ fileName: "Inter.4a8c1f02.woff2" })).toBe(true);
    expect(isContentHashedFileName({ fileName: "x-ab_cd-ef.js" })).toBe(true);
    expect(isContentHashedFileName({ fileName: "x-ABCDEFGH.js" })).toBe(true);
  });
  it("rejects a hash of the wrong length", () => {
    expect(isContentHashedFileName({ fileName: "index-abcdefg.js" })).toBe(false);
    expect(isContentHashedFileName({ fileName: "Page-gsnfmvk.js" })).toBe(false);
  });
  it("rejects un-hashed names, including plain lowercase words", () => {
    expect(isContentHashedFileName({ fileName: "remoteEntry.js" })).toBe(false);
    expect(isContentHashedFileName({ fileName: "mf-manifest.json" })).toBe(false);
    expect(isContentHashedFileName({ fileName: "favicon.svg" })).toBe(false);
    expect(isContentHashedFileName({ fileName: "mf-stats.json" })).toBe(false);
  });
});
