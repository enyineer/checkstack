import { describe, expect, it } from "bun:test";

import { isImportAnnotationEnabled } from "./annotations";

describe("Backstage annotations", () => {

  it("only imports on an exact, case-insensitive \"true\"", () => {
    expect(isImportAnnotationEnabled({ value: "true" })).toBe(true);
    expect(isImportAnnotationEnabled({ value: " TRUE " })).toBe(true);
    expect(isImportAnnotationEnabled({ value: "yes" })).toBe(false);
    expect(isImportAnnotationEnabled({ value: "false" })).toBe(false);
    expect(isImportAnnotationEnabled({ value: undefined })).toBe(false);
  });
});
