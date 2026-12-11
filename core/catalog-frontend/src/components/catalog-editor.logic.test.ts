import { describe, expect, it } from "bun:test";

import {
  catalogSaveError,
  deriveCatalogEditorErrors,
  hasCatalogEditorErrors,
} from "./catalog-editor.logic";

describe("deriveCatalogEditorErrors", () => {
  it("asks for a name instead of silently not saving", () => {
    expect(deriveCatalogEditorErrors({ name: "  " })).toEqual({ name: "Enter a name." });
  });

  it("flags a repeated custom field key", () => {
    const errors = deriveCatalogEditorErrors({
      name: "Payments",
      fields: [
        { key: "region", value: "eu" },
        { key: "region ", value: "us" },
      ],
    });
    expect(errors.fields).toBeDefined();
    expect(errors.name).toBeUndefined();
  });

  it("is empty for a valid draft", () => {
    const errors = deriveCatalogEditorErrors({
      name: "Payments",
      fields: [{ key: "region", value: "eu" }, { key: "", value: "" }],
    });
    expect(hasCatalogEditorErrors(errors)).toBe(false);
  });
});

describe("catalogSaveError", () => {
  it("reports any other failure on the form", () => {
    expect(
      catalogSaveError({ error: new Error("Name already taken"), fallback: "Could not save." }),
    ).toEqual({ form: "Name already taken" });
  });
});
