import { describe, expect, it } from "bun:test";

import {
  BACKSTAGE_ANNOTATION_IMPORT,
  BACKSTAGE_ANNOTATION_SYSTEM_ID,
  BACKSTAGE_ANNOTATIONS,
  isImportAnnotationEnabled,
} from "./index";

describe("Backstage annotations", () => {
  it("uses the frozen annotation names", () => {
    expect(BACKSTAGE_ANNOTATION_SYSTEM_ID).toBe("checkstack.dev/system-id");
    expect(BACKSTAGE_ANNOTATION_IMPORT).toBe("checkstack.dev/import");
    expect(BACKSTAGE_ANNOTATIONS.systemId).toBe(BACKSTAGE_ANNOTATION_SYSTEM_ID);
    expect(BACKSTAGE_ANNOTATIONS.import).toBe(BACKSTAGE_ANNOTATION_IMPORT);
  });

  it("only imports on an exact, case-insensitive \"true\"", () => {
    expect(isImportAnnotationEnabled({ value: "true" })).toBe(true);
    expect(isImportAnnotationEnabled({ value: " TRUE " })).toBe(true);
    expect(isImportAnnotationEnabled({ value: "yes" })).toBe(false);
    expect(isImportAnnotationEnabled({ value: "false" })).toBe(false);
    expect(isImportAnnotationEnabled({ value: undefined })).toBe(false);
  });
});
