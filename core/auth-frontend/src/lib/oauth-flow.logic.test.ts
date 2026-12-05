import { describe, expect, test } from "bun:test";
import {
  hasSignedOAuthQuery,
  readClientName,
  readOAuthRequestDetails,
  resolveOAuthRedirect,
} from "./oauth-flow.logic";

// What better-auth's OAuth provider appends when it redirects the browser to
// the login / consent page: the original authorize params, plus a signature.
const signed =
  "?response_type=code&client_id=abc&scope=openid+checkstack%3Aread&redirect_uri=http%3A%2F%2F127.0.0.1%3A9%2Fcb&exp=1&sig=xyz";

describe("hasSignedOAuthQuery", () => {
  test("detects an in-progress OAuth authorization (signed query)", () => {
    expect(hasSignedOAuthQuery(signed)).toBe(true);
  });

  test("a normal login URL is not an OAuth flow", () => {
    expect(hasSignedOAuthQuery("")).toBe(false);
    expect(hasSignedOAuthQuery("?redirect=/x")).toBe(false);
  });
});

describe("readOAuthRequestDetails", () => {
  test("reads the requesting client and scopes", () => {
    expect(readOAuthRequestDetails(signed)).toEqual({
      clientId: "abc",
      scopes: ["openid", "checkstack:read"],
    });
  });

  test("missing client id yields undefined", () => {
    expect(readOAuthRequestDetails("?sig=1&scope=a")).toBeUndefined();
  });
});

describe("resolveOAuthRedirect", () => {
  test("follows better-auth's { redirect: true, url } continuation", () => {
    expect(
      resolveOAuthRedirect({ redirect: true, url: "http://127.0.0.1:9/cb?code=1" }),
    ).toBe("http://127.0.0.1:9/cb?code=1");
  });

  test("ignores anything else (e.g. a plain sign-in session body)", () => {
    expect(resolveOAuthRedirect({ user: { id: "u" }, token: "t" })).toBeUndefined();
    expect(resolveOAuthRedirect({ redirect: false, url: "/x" })).toBeUndefined();
    expect(resolveOAuthRedirect(null)).toBeUndefined();
  });
});

describe("readClientName", () => {
  test("reads the DCR client_name", () => {
    expect(readClientName({ client_id: "x", client_name: "Claude Code" })).toBe(
      "Claude Code",
    );
  });

  test("absent or blank names fall back to undefined", () => {
    expect(readClientName({ client_id: "x" })).toBeUndefined();
    expect(readClientName({ client_name: "  " })).toBeUndefined();
    expect(readClientName(undefined)).toBeUndefined();
  });
});
