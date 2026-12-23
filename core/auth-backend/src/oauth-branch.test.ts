import { describe, expect, test } from "bun:test";
import type { RealUser } from "@checkstack/backend-api";
import { writeToolsLevelFromScopes } from "@checkstack/auth-common";
import { hashOAuthToken, narrowedPrincipalFromSession } from "./oauth-branch";

const CATALOG = [
  "incident.incident.read",
  "incident.incident.manage",
  "anomaly.anomaly.read",
];

function liveUser(accessRules: string[]): RealUser {
  return {
    type: "user",
    id: "u1",
    email: "u1@example.com",
    name: "User One",
    roles: ["users"],
    accessRules,
    teamIds: ["team-a", "team-b"],
  };
}

describe("narrowedPrincipalFromSession (§6.3)", () => {
  test("accessRules = granted ∩ liveRules (NOT the full live rules)", () => {
    const principal = narrowedPrincipalFromSession({
      session: {
        userId: "u1",
        scopes: "incident.incident.read incident.incident.manage",
      },
      principal: {
        base: liveUser(["incident.incident.read", "anomaly.anomaly.read"]),
        catalog: CATALOG,
      },
    });
    // manage granted but not held -> dropped; anomaly held but not granted -> absent.
    expect(principal?.accessRules).toEqual(["incident.incident.read"]);
  });

  test("teamIds are inherited verbatim from the live enrichment", () => {
    const principal = narrowedPrincipalFromSession({
      session: { userId: "u1", scopes: "incident.incident.read" },
      principal: {
        base: liveUser(["incident.incident.read"]),
        catalog: CATALOG,
      },
    });
    expect(principal?.teamIds).toEqual(["team-a", "team-b"]);
    expect(principal?.type).toBe("user");
  });

  test("a rule the principal has since LOST is dropped (live narrowing)", () => {
    const principal = narrowedPrincipalFromSession({
      session: { userId: "u1", scopes: "incident.incident.manage" },
      principal: {
        // The live user no longer has manage.
        base: liveUser(["incident.incident.read"]),
        catalog: CATALOG,
      },
    });
    expect(principal?.accessRules).toEqual([]);
  });

  test("a token with no granted scopes is treated as unauthenticated", () => {
    const principal = narrowedPrincipalFromSession({
      session: { userId: "u1", scopes: "" },
      principal: { base: liveUser(["incident.incident.read"]), catalog: CATALOG },
    });
    expect(principal).toBeUndefined();
  });

  test("admin token carries the concrete granted set, never the bare wildcard", () => {
    const principal = narrowedPrincipalFromSession({
      session: { userId: "u1", scopes: "checkstack:write" },
      principal: { base: liveUser(["*"]), catalog: CATALOG },
    });
    expect(principal?.accessRules?.sort()).toEqual([...CATALOG].sort());
    expect(principal?.accessRules).not.toContain("*");
  });

  test("carries the connection's chosen write level for the MCP server", () => {
    const credentialOf = (scopes: string) =>
      narrowedPrincipalFromSession({
        session: { userId: "u1", scopes },
        principal: { base: liveUser(["*"]), catalog: CATALOG },
      })?.credential;
    const levelOf = (scopes: string) => {
      const credential = credentialOf(scopes);
      if (credential?.kind !== "oauth-token") throw new Error("expected an OAuth credential");
      return writeToolsLevelFromScopes(credential.scopes);
    };
    expect(credentialOf("checkstack:read checkstack:write")).toEqual({
      kind: "oauth-token",
      scopes: ["checkstack:read", "checkstack:write"],
    });
    expect(levelOf("checkstack:read checkstack:write")).toBe("all");
    expect(levelOf("checkstack:read checkstack:write:safe")).toBe("non-destructive");
    expect(levelOf("checkstack:read checkstack:write:none")).toBe("none");
    // A token issued before the choice existed reads as all (the ceiling).
    expect(levelOf("checkstack:read")).toBe("all");
  });
});

describe("hashOAuthToken", () => {
  test("matches Better Auth OAuth Provider's SHA-256/base64url storage", () => {
    expect(hashOAuthToken("fixture-oauth-token")).toBe(
      "4gVykVCYZuw8jfSpAK4AGtWTSqlRvrmk5HUGLus2Mjo",
    );
  });
});
