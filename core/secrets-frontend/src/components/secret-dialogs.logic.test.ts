import { describe, expect, it } from "bun:test";
import { deriveAddSecretErrors, hasAddSecretErrors } from "./secret-dialogs.logic";

describe("deriveAddSecretErrors", () => {
  it("asks for a name and a value", () => {
    const errors = deriveAddSecretErrors({ name: "", value: "", rotateText: "" });
    expect(errors.name).toBe("Enter a name.");
    expect(errors.value).toBe("Enter the secret value.");
    expect(errors.rotateEveryDays).toBeUndefined();
    expect(hasAddSecretErrors(errors)).toBe(true);
  });

  it("rejects a name that a secret reference cannot resolve", () => {
    const errors = deriveAddSecretErrors({ name: "1 token", value: "x", rotateText: "" });
    expect(errors.name).toContain("Start with a letter");
  });

  it("rejects an out-of-range rotation period", () => {
    const errors = deriveAddSecretErrors({ name: "jira_token", value: "x", rotateText: "0" });
    expect(errors.rotateEveryDays).toContain("between 1 and 3650");
  });

  it("passes a complete secret", () => {
    const errors = deriveAddSecretErrors({ name: " jira_token ", value: "x", rotateText: "90" });
    expect(hasAddSecretErrors(errors)).toBe(false);
  });
});
