import { describe, expect, it } from "bun:test";
import { signedInVerdict } from "./signed-in-verdict.logic";

describe("signedInVerdict", () => {
  it("refuses a guest an authenticated-only procedure", () => {
    expect(
      signedInVerdict({ userType: "authenticated", loading: false, isAuthenticated: false }),
    ).toEqual({ loading: false, allowed: false });
    expect(
      signedInVerdict({ userType: "user", loading: false, isAuthenticated: false }),
    ).toEqual({ loading: false, allowed: false });
  });

  it("admits a signed-in caller", () => {
    expect(
      signedInVerdict({ userType: "authenticated", loading: false, isAuthenticated: true }),
    ).toEqual({ loading: false, allowed: true });
  });

  it("admits everyone to a public or anonymous procedure, even while loading", () => {
    for (const userType of ["public", "anonymous"]) {
      expect(signedInVerdict({ userType, loading: true, isAuthenticated: false })).toEqual({
        loading: false,
        allowed: true,
      });
    }
  });

  it("stays loading until the session is known", () => {
    expect(
      signedInVerdict({ userType: "authenticated", loading: true, isAuthenticated: false }),
    ).toEqual({ loading: true, allowed: false });
  });
});
