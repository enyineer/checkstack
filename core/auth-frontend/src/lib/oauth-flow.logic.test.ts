import { describe, expect, test } from "bun:test";
import { MCP_WRITE_TOOLS_LABELS } from "@checkstack/auth-common";
import {
  consentWriteLevelOptions,
  displayScopes,
  hasSignedOAuthQuery,
  readClientName,
  readOAuthRequestDetails,
  resolveOAuthRedirect,
  authorizationResumeUrl,
  rememberAuthorization,
  takePendingAuthorization,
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

// A modern client requests every advertised scope, including all three write
// level markers.
const allScopes = [
  "openid",
  "checkstack:read",
  "checkstack:write:none",
  "checkstack:write:safe",
  "checkstack:write",
];

describe("consentWriteLevelOptions", () => {
  test("offers every level up to the ceiling, weakest first", () => {
    expect(
      consentWriteLevelOptions({ ceiling: "all", requestedScopes: allScopes }).map(
        (option) => option.level,
      ),
    ).toEqual(["none", "non-destructive", "all"]);
    expect(
      consentWriteLevelOptions({
        ceiling: "non-destructive",
        requestedScopes: allScopes,
      }).map((option) => option.level),
    ).toEqual(["none", "non-destructive"]);
    expect(
      consentWriteLevelOptions({ ceiling: "none", requestedScopes: allScopes }).map(
        (option) => option.level,
      ),
    ).toEqual(["none"]);
  });

  test("defaults to read-only: the first option is none", () => {
    const options = consentWriteLevelOptions({
      ceiling: "all",
      requestedScopes: allScopes,
    });
    expect(options[0]?.level).toBe("none");
  });

  test("labels come from MCP_WRITE_TOOLS_LABELS", () => {
    const options = consentWriteLevelOptions({
      ceiling: "all",
      requestedScopes: allScopes,
    });
    expect(options.map((option) => option.label)).toEqual(
      Object.values(MCP_WRITE_TOOLS_LABELS).map((entry) => entry.label),
    );
  });

  test("an app that names its rules is offered its levels, worded for those rules", () => {
    const options = consentWriteLevelOptions({
      ceiling: "all",
      requestedScopes: ["checkstack:read", "checkstack:level:safe", "checkstack:level:all", "catalog.system.manage"],
    });
    expect(options.map((option) => option.level)).toEqual(["non-destructive", "all"]);
    for (const { description } of options) expect(description).toContain("the list above");
    expect(
      consentWriteLevelOptions({
        ceiling: "none",
        requestedScopes: ["checkstack:level:safe", "catalog.system.manage"],
      }),
    ).toEqual([]);
  });

  test("drops a level the client did not request (it cannot be granted)", () => {
    expect(
      consentWriteLevelOptions({
        ceiling: "all",
        requestedScopes: ["checkstack:read", "checkstack:write"],
      }).map((option) => option.level),
    ).toEqual(["all"]);
  });
});

describe("displayScopes", () => {
  test("hides the internal write-level markers", () => {
    expect(displayScopes(allScopes)).toEqual(["openid", "checkstack:read"]);
  });
});

describe("resuming an authorization after another sign-in method", () => {
  const baseUrl = "https://cs.example";
  const search = "?client_id=c&state=s&scope=a+b&prompt=login&exp=1&ba_iat=2&sig=x";
  const url = `${baseUrl}/api/auth/oauth2/authorize?client_id=c&state=s&scope=a+b`;
  const memory = () => {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    };
  };

  test("reopens the request without the sign-in page's signature", () => {
    expect(authorizationResumeUrl({ search, baseUrl })).toBe(url);
    expect(authorizationResumeUrl({ search: "?returnTo=/x", baseUrl })).toBeUndefined();
  });

  test("is taken once, only while fresh and only for this server", () => {
    const storage = memory();
    rememberAuthorization({ url, storage, now: 0 });
    expect(takePendingAuthorization({ storage, baseUrl, now: 1000 })).toBe(url);
    expect(takePendingAuthorization({ storage, baseUrl, now: 1000 })).toBeUndefined();
    rememberAuthorization({ url, storage, now: 0 });
    expect(takePendingAuthorization({ storage, baseUrl, now: 3_600_000 })).toBeUndefined();
    rememberAuthorization({ url: "https://evil.example/x", storage, now: 0 });
    expect(takePendingAuthorization({ storage, baseUrl, now: 1 })).toBeUndefined();
  });
});
