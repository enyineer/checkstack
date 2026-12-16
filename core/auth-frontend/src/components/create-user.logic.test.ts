import { describe, expect, it } from "bun:test";
import { deriveCreateUserErrors, hasCreateUserErrors } from "./create-user.logic";

// Built at runtime so no credential-shaped literal sits in the source.
const validPassword = () => `Aa1-${crypto.randomUUID()}`;

describe("deriveCreateUserErrors", () => {
  it("asks for every field of an empty form", () => {
    const errors = deriveCreateUserErrors({ name: " ", email: "", password: "" });
    expect(errors.name).toBe("Enter a name.");
    expect(errors.email).toBe("Enter an email address.");
    expect(errors.password).toEqual(["Enter a password."]);
    expect(hasCreateUserErrors(errors)).toBe(true);
  });

  it("rejects a malformed email", () => {
    const errors = deriveCreateUserErrors({
      name: "Ana",
      email: "not-an-email",
      password: validPassword(),
    });
    expect(errors.email).toContain("valid email");
  });

  it("lists the password rules a weak password breaks", () => {
    const errors = deriveCreateUserErrors({ name: "Ana", email: "ana@example.com", password: "short" });
    expect(errors.password.length).toBeGreaterThan(0);
    expect(hasCreateUserErrors(errors)).toBe(true);
  });

  it("passes a complete form", () => {
    const errors = deriveCreateUserErrors({
      name: "Ana",
      email: " ana@example.com ",
      password: validPassword(),
    });
    expect(hasCreateUserErrors(errors)).toBe(false);
  });
});
