import { describe, expect, test } from "bun:test";
import { MCP_WRITE_TOOLS_LABELS } from "@checkstack/auth-common";
import {
  consentGrantedScopes,
  consentWriteLevelOptions,
  displayScopes,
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

  test("drops a level the client did not request (it cannot be granted)", () => {
    expect(
      consentWriteLevelOptions({
        ceiling: "all",
        requestedScopes: ["checkstack:read", "checkstack:write"],
      }).map((option) => option.level),
    ).toEqual(["all"]);
  });
});

describe("consentGrantedScopes", () => {
  test("grants exactly one write-level marker, the chosen one", () => {
    for (const level of ["none", "non-destructive", "all"] as const) {
      const granted = consentGrantedScopes({
        requestedScopes: allScopes,
        level,
      });
      const markers = granted.filter((scope) =>
        ["checkstack:write:none", "checkstack:write:safe", "checkstack:write"].includes(
          scope,
        ),
      );
      expect(markers).toEqual([
        level === "none"
          ? "checkstack:write:none"
          : level === "non-destructive"
            ? "checkstack:write:safe"
            : "checkstack:write",
      ]);
      expect(granted).toContain("checkstack:read");
      expect(granted).toContain("openid");
    }
  });

  test("never grants a marker the client did not request", () => {
    // A client that only requested the read scope cannot be granted a level:
    // it stays read-only.
    expect(
      consentGrantedScopes({
        requestedScopes: ["checkstack:read"],
        level: "none",
      }),
    ).toEqual(["checkstack:read"]);
    // A client that requested only the write bundle can be granted `all`.
    expect(
      consentGrantedScopes({
        requestedScopes: ["checkstack:read", "checkstack:write"],
        level: "all",
      }),
    ).toEqual(["checkstack:read", "checkstack:write"]);
  });
});

describe("displayScopes", () => {
  test("hides the internal write-level markers", () => {
    expect(displayScopes(allScopes)).toEqual(["openid", "checkstack:read"]);
  });
});
