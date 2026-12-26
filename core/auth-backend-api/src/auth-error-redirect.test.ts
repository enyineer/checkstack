import { describe, it, expect } from "bun:test";
import { readSignInMessage } from "@checkstack/auth-common";
import { notFound } from "@checkstack/backend-api";
import {
  redirectToAuthError,
  signInErrorMessage,
  SignInRefusedError,
} from "./auth-error-redirect";

describe("redirectToAuthError", () => {
  const message = "Username or password is not right.";
  const sent = (frontendUrl: string) => {
    const response = redirectToAuthError({ message, frontendUrl });
    expect(response.status).toBe(302);
    const [cookie = ""] = response.headers.getSetCookie();
    return { location: response.headers.get("location"), cookie };
  };

  it("puts a fixed code in the address and the message in the cookie", () => {
    const { location, cookie } = sent("https://app.test");
    expect(location).toBe("https://app.test/auth/error?error=sign_in_refused");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    expect(cookie).not.toContain("HttpOnly");
    expect(readSignInMessage({ cookies: cookie.split(";")[0] ?? "", secure: true })).toBe(message);
  });

  it("works in development and under a base path", () => {
    const dev = sent("http://localhost:5173");
    expect(dev.location).toBe("http://localhost:5173/auth/error?error=sign_in_refused");
    // A cookie belongs to a host, not to a port; http needs one without Secure.
    expect(dev.cookie).not.toMatch(/Secure|Domain|__Host-/);
    const nested = sent("https://app.test/checkstack");
    expect(nested.location).toBe(
      "https://app.test/checkstack/auth/error?error=sign_in_refused",
    );
    expect(nested.cookie).toContain("Path=/;");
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
