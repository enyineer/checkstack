import { describe, it, expect } from "bun:test";
import {
  metadataToRows,
  rowsToMetadata,
  hasDuplicateKeys,
  type CustomFieldRow,
} from "./environment-fields.logic";

const row = (key: string, value: string): CustomFieldRow => ({ key, value });

describe("metadataToRows", () => {
  it("returns no rows for null/undefined/empty", () => {
    expect(metadataToRows(null)).toEqual([]);
    expect(metadataToRows(undefined)).toEqual([]);
    expect(metadataToRows({})).toEqual([]);
  });

  it("expands string fields verbatim", () => {
    const rows = metadataToRows({ baseUrl: "https://x", region: "eu" });
    expect(rows.map((r) => [r.key, r.value])).toEqual([
      ["baseUrl", "https://x"],
      ["region", "eu"],
    ]);
  });

  it("stringifies non-string values", () => {
    const rows = metadataToRows({ tier: 1, enabled: true, list: ["a"] });
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    expect(byKey.tier).toBe("1");
    expect(byKey.enabled).toBe("true");
    expect(byKey.list).toBe('["a"]');
  });
});

describe("rowsToMetadata", () => {
  it("collapses rows into a record", () => {
    expect(rowsToMetadata([row("baseUrl", "https://x"), row("tier", "1")])).toEqual({
      baseUrl: "https://x",
      tier: "1",
    });
  });

  it("drops rows with a blank/whitespace key", () => {
    expect(rowsToMetadata([row("", "ignored"), row("  ", "x"), row("k", "v")])).toEqual({
      k: "v",
    });
  });

  it("trims keys but keeps values verbatim", () => {
    expect(rowsToMetadata([row("  region  ", "  eu  ")])).toEqual({
      region: "  eu  ",
    });
  });

  it("last duplicate key wins", () => {
    expect(rowsToMetadata([row("k", "first"), row("k", "second")])).toEqual({
      k: "second",
    });
  });
});

describe("hasDuplicateKeys", () => {
  it("is false when keys are unique", () => {
    expect(hasDuplicateKeys([row("a", "1"), row("b", "2")])).toBe(false);
  });

  it("ignores blank keys", () => {
    expect(hasDuplicateKeys([row("", "1"), row("", "2"), row("a", "3")])).toBe(false);
  });

  it("detects duplicate non-blank keys (after trim)", () => {
    expect(hasDuplicateKeys([row("a ", "1"), row(" a", "2")])).toBe(true);
  });
});
