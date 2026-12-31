import { describe, expect, it } from "bun:test";
import { deriveCreateUserErrors, hasCreateUserErrors } from "./create-user.logic";

describe("deriveCreateUserErrors", () => {
  it("asks for every field of an empty form", () => {
    const errors = deriveCreateUserErrors({ name: " ", email: "" });
    expect(errors.name).toBe("Enter a name.");
    expect(errors.email).toBe("Enter an email address.");
    expect(hasCreateUserErrors(errors)).toBe(true);
  });

  it("rejects a malformed email", () => {
    const errors = deriveCreateUserErrors({
      name: "Ana",
      email: "not-an-email",
    });
    expect(errors.email).toContain("valid email");
  });

  it("passes a complete form", () => {
    const errors = deriveCreateUserErrors({
      name: "Ana",
      email: " ana@example.com ",
    });
    expect(hasCreateUserErrors(errors)).toBe(false);
  });
});
