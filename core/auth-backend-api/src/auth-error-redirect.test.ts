import { describe, it, expect } from "bun:test";
import { notFound } from "@checkstack/backend-api";
import {
  buildAuthErrorUrl,
  encodeAuthError,
  redirectToAuthError,
  signInErrorMessage,
  SignInRefusedError,
} from "./auth-error-redirect";

const FRONTEND = "https://app.test";

describe("encodeAuthError", () => {
  it("replaces every space with an underscore (better-auth convention)", () => {
    expect(encodeAuthError({ message: "Invalid login attempt" })).toBe(
      "Invalid_login_attempt",
    );
  });

  it("leaves a message without spaces unchanged", () => {
    expect(encodeAuthError({ message: "unauthorized" })).toBe("unauthorized");
  });

  it("collapses nothing - each space becomes exactly one underscore", () => {
    expect(encodeAuthError({ message: "a  b" })).toBe("a__b");
  });
});

describe("buildAuthErrorUrl", () => {
  it("builds the error path with the space-to-underscore message", () => {
    // encodeURIComponent leaves underscores intact, so spaces survive as "_".
    expect(buildAuthErrorUrl({ message: "Access denied", frontendUrl: FRONTEND })).toBe(
      "https://app.test/auth/error?error=Access_denied",
    );
  });

  it("percent-encodes characters that are unsafe in a query value", () => {
    // '&' and '=' would otherwise break out of the query parameter; the second
    // encoding pass escapes them after spaces have become underscores.
    expect(buildAuthErrorUrl({ message: "a & b = c", frontendUrl: FRONTEND })).toBe(
      "https://app.test/auth/error?error=a_%26_b_%3D_c",
    );
  });

  it("guards against query-injection via an open-redirect-style payload", () => {
    const url = buildAuthErrorUrl({
      message: "x&redirect=https://evil.test",
      frontendUrl: FRONTEND,
    });
    expect(url).toBe(
      "https://app.test/auth/error?error=x%26redirect%3Dhttps%3A%2F%2Fevil.test",
    );
    // The injected '&' is encoded, so it cannot start a new query parameter.
    expect(url).not.toContain("&redirect=");
  });
});

describe("redirectToAuthError", () => {
  it("returns a 302 redirect to the built error url", () => {
    const response = redirectToAuthError({
      message: "Session expired",
      frontendUrl: FRONTEND,
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://app.test/auth/error?error=Session_expired",
    );
  });
});

describe("signInErrorMessage", () => {
  const fallback = "Sign-in failed. Try again.";
  const shown = (error: unknown) => signInErrorMessage({ error, fallback });

  it("shows a refusal meant for the person", () => {
    expect(shown(new SignInRefusedError("You have no account here yet."))).toBe(
      "You have no account here yet.",
    );
    expect(shown(notFound({ what: "Role" }))).toBe("Role not found");
  });

  it("never shows what a connection or a library says", () => {
    for (const error of [
      new Error("connect ECONNREFUSED ldap://10.0.4.12:389"),
      Object.assign(new Error("bind DN cn=svc,dc=corp rejected"), { code: 49 }),
      Object.assign(new Error("relation user missing"), { code: "INTERNAL_SERVER_ERROR", status: 500 }),
      "text",
      undefined,
    ]) {
      expect(shown(error)).toBe(fallback);
    }
  });
});
