import { describe, expect, it } from "bun:test";

import { duplicateKeyIndexes, duplicateKeyMessage } from "./KeyValueEditor.logic";

describe("duplicateKeyIndexes", () => {
  it("flags every later row that repeats a key, ignoring surrounding spaces", () => {
    expect(
      duplicateKeyIndexes([
        { key: "region" },
        { key: "tier" },
        { key: " region " },
        { key: "region" },
      ]),
    ).toEqual([2, 3]);
  });

  it("ignores blank keys (rows still being filled in)", () => {
    expect(duplicateKeyIndexes([{ key: "" }, { key: "  " }, { key: "a" }])).toEqual([]);
  });
});

describe("duplicateKeyMessage", () => {
  it("names the key with the field's own label", () => {
    expect(duplicateKeyMessage({ keyLabel: "Header" })).toBe(
      "This header is already used above. Each header can appear once.",
    );
  });
});
