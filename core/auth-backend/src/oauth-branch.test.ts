import { describe, expect, test } from "bun:test";
import type { RealUser } from "@checkstack/backend-api";
import type { McpWriteToolsPolicy } from "@checkstack/auth-common";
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
      writeCeiling: "all",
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
      writeCeiling: "all",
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
      writeCeiling: "all",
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
      writeCeiling: "all",
      session: { userId: "u1", scopes: "" },
      principal: { base: liveUser(["incident.incident.read"]), catalog: CATALOG },
    });
    expect(principal).toBeUndefined();
  });

  test("admin token carries the concrete granted set, never the bare wildcard", () => {
    const principal = narrowedPrincipalFromSession({
      writeCeiling: "all",
      session: { userId: "u1", scopes: "checkstack:write" },
      principal: { base: liveUser(["*"]), catalog: CATALOG },
    });
    expect(principal?.accessRules?.sort()).toEqual([...CATALOG].sort());
    expect(principal?.accessRules).not.toContain("*");
  });

  const credentialOf = ({
    scopes,
    rules = ["*"],
    writeCeiling = "all",
  }: {
    scopes: string;
    rules?: string[];
    writeCeiling?: McpWriteToolsPolicy;
  }) => {
    const credential = narrowedPrincipalFromSession({
      session: { userId: "u1", scopes },
      principal: { base: liveUser(rules), catalog: CATALOG },
      writeCeiling,
    })?.credential;
    if (credential?.kind !== "oauth-token") throw new Error("expected an OAuth credential");
    return credential;
  };

  test("carries the write level: the lower of the user's choice and the ceiling", () => {
    const effectOf = (scopes: string, writeCeiling?: McpWriteToolsPolicy) =>
      credentialOf({ scopes, writeCeiling }).maxEffect;
    expect(effectOf("checkstack:read checkstack:write")).toBe("destructive");
    expect(effectOf("checkstack:read checkstack:write:safe")).toBe("mutate");
    expect(effectOf("checkstack:read checkstack:write:none")).toBe("read");
    expect(effectOf("checkstack:read")).toBe("read");
    expect(effectOf("checkstack:level:safe incident.incident.manage")).toBe("mutate");
    expect(effectOf("checkstack:level:all incident.incident.manage")).toBe("destructive");
    expect(effectOf("checkstack:level:all incident.incident.manage", "none")).toBe("read");
    expect(effectOf("incident.incident.manage")).toBe("read");
    expect(effectOf("checkstack:read checkstack:write", "non-destructive")).toBe("mutate");
    expect(effectOf("checkstack:read checkstack:write", "none")).toBe("read");
    expect(effectOf("checkstack:read checkstack:write:none", "all")).toBe("read");
  });

  test("a level without a rule set leaves only the rules the app named", () => {
    const { grantedRules } = credentialOf({ scopes: "checkstack:level:all incident.incident.read" });
    expect(grantedRules.filter((rule) => !rule.startsWith("checkstack:"))).toEqual(["incident.incident.read"]);
  });

  test("carries every rule the scopes stand for, held or not, but never the wildcard", () => {
    // The user's team roles are not in their rules, so what bounds them must
    // not be narrowed to those rules.
    const read = credentialOf({ scopes: "checkstack:read", rules: [] });
    expect([...read.grantedRules].sort()).toEqual([
      "anomaly.anomaly.read",
      "incident.incident.read",
    ]);
    expect(credentialOf({ scopes: "* incident.incident.read" }).grantedRules).toEqual([
      "incident.incident.read",
    ]);
  });
});

describe("hashOAuthToken", () => {
  test("matches Better Auth OAuth Provider's SHA-256/base64url storage", () => {
    expect(hashOAuthToken("fixture-oauth-token")).toBe(
      "4gVykVCYZuw8jfSpAK4AGtWTSqlRvrmk5HUGLus2Mjo",
    );
  });
});
