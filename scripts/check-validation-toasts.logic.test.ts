import { describe, expect, test } from "bun:test";
import { findValidationToasts } from "./check-validation-toasts.logic.ts";

describe("findValidationToasts", () => {
  test("flags a required-field toast, also across a line break", () => {
    const source = [
      `toast.error("Name is required");`,
      `toast.warning(`,
      `  "Please select a user",`,
      `);`,
      "toast.error(`Name, description, and at least one target are required.`);",
    ].join("\n");
    expect(findValidationToasts({ source })).toEqual([
      "Name is required",
      "Please select a user",
      "Name, description, and at least one target are required.",
    ]);
  });

  test("ignores outcome toasts, success toasts and comments", () => {
    const source = [
      `toast.error("Failed to copy to clipboard");`,
      `toast.success("Name is required");`,
      `// toast.error("Region is required");`,
      `toast.error(message);`,
    ].join("\n");
    expect(findValidationToasts({ source })).toEqual([]);
  });
});
