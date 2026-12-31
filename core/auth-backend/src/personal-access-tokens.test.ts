import { describe, expect, it } from "bun:test";
import type { RealUser } from "@checkstack/backend-api";
import { isAccessRuleSatisfied } from "@checkstack/common";
import {
  canMintPersonalAccessToken,
  generatePersonalAccessToken,
  isPersonalAccessTokenPrincipal,
  parsePersonalAccessToken,
  personalAccessTokenStatus,
  shouldTouchLastUsed,
  toPersonalAccessTokenPrincipal,
  verifyPersonalAccessToken,
} from "./personal-access-tokens";
import { narrowedPrincipalFromSession } from "./oauth-branch";

const now = new Date("2026-06-01T12:00:00Z");
const future = new Date("2026-09-01T00:00:00Z");
const past = new Date("2026-05-01T00:00:00Z");

function storedFor({ secret }: { secret: string }) {
  const generated = generatePersonalAccessToken();
  // Re-hash the given secret through the same path the store uses.
  const parsed = parsePersonalAccessToken({
    authorization: `Bearer ${generated.token}`,
  });
  return { generated, parsed, secret };
}

describe("token format", () => {
  it("round-trips through the Authorization header", () => {
    const { generated, parsed } = storedFor({ secret: "" });
    expect(generated.token.startsWith("ckpat_")).toBe(true);
    expect(parsed).toEqual({ id: generated.id, secret: generated.secret });
    expect(generated.prefix).toBe(`ckpat_${generated.id.slice(0, 8)}`);
    // The display prefix never contains the secret.
    expect(generated.prefix.includes(generated.secret)).toBe(false);
  });

  it("ignores application keys, OAuth tokens and malformed tokens", () => {
    for (const authorization of [
      undefined,
      "Bearer ck_00000000-0000-0000-0000-000000000000_x",
      "Bearer some-opaque-oauth-token",
      "Bearer ckpat_short_secret",
      "Bearer ckpat_00000000-0000-0000-0000-000000000000_",
      "Basic ckpat_00000000-0000-0000-0000-000000000000_x",
    ]) {
      expect(parsePersonalAccessToken({ authorization })).toBeUndefined();
    }
  });
});

describe("verifyPersonalAccessToken", () => {
  const { generated } = storedFor({ secret: "" });
  const row = { tokenHash: generated.tokenHash, expiresAt: future, revokedAt: null };

  it("accepts the right secret on an active token", () => {
    expect(verifyPersonalAccessToken({ row, secret: generated.secret, now })).toEqual({ ok: true });
  });

  it("rejects a wrong secret", () => {
    expect(verifyPersonalAccessToken({ row, secret: "nope", now })).toEqual({
      ok: false,
      reason: "mismatch",
    });
  });

  it("rejects an expired token even with the right secret", () => {
    expect(
      verifyPersonalAccessToken({ row: { ...row, expiresAt: past }, secret: generated.secret, now }),
    ).toEqual({ ok: false, reason: "expired" });
    // Expiry is inclusive: a token stops working AT expiresAt.
    expect(
      verifyPersonalAccessToken({ row: { ...row, expiresAt: now }, secret: generated.secret, now }).ok,
    ).toBe(false);
  });

  it("rejects a revoked token even with the right secret", () => {
    expect(
      verifyPersonalAccessToken({ row: { ...row, revokedAt: past }, secret: generated.secret, now }),
    ).toEqual({ ok: false, reason: "revoked" });
  });

  it("never stores the secret itself", () => {
    expect(generated.tokenHash).not.toContain(generated.secret);
    expect(generated.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("status and lastUsedAt throttle", () => {
  it("reports revoked before expired", () => {
    expect(personalAccessTokenStatus({ expiresAt: past, revokedAt: past, now })).toBe("revoked");
    expect(personalAccessTokenStatus({ expiresAt: past, revokedAt: null, now })).toBe("expired");
    expect(personalAccessTokenStatus({ expiresAt: future, revokedAt: null, now })).toBe("active");
  });

  it("writes lastUsedAt at most once a minute", () => {
    expect(shouldTouchLastUsed({ lastUsedAt: null, now })).toBe(true);
    expect(shouldTouchLastUsed({ lastUsedAt: new Date(now.getTime() - 30_000), now })).toBe(false);
    expect(shouldTouchLastUsed({ lastUsedAt: new Date(now.getTime() - 61_000), now })).toBe(true);
  });
});

describe("a token cannot exceed its owner", () => {
  const owner: RealUser = {
    type: "user",
    id: "u1",
    accessRules: ["incident.incident.read"],
    roles: ["users"],
    teamIds: ["t1"],
  };

  it("carries exactly the owner's live rules, roles and teams", () => {
    const principal = toPersonalAccessTokenPrincipal({ owner, tokenId: "tok" });
    expect(principal.accessRules).toEqual(owner.accessRules);
    expect(principal.roles).toEqual(owner.roles);
    expect(principal.teamIds).toEqual(owner.teamIds);
    expect(principal.id).toBe("u1");
    expect(
      isAccessRuleSatisfied(principal.accessRules ?? [], {
        id: "incident.manage",
        resource: "incident",
        level: "manage",
        pluginId: "incident",
      }),
    ).toBe(false);
  });

  it("loses a permission as soon as the owner does (built from the live enrichment)", () => {
    const demoted: RealUser = { ...owner, accessRules: [] };
    const principal = toPersonalAccessTokenPrincipal({ owner: demoted, tokenId: "tok" });
    expect(principal.accessRules).toEqual([]);
  });

  it("is marked as a token principal", () => {
    expect(isPersonalAccessTokenPrincipal(toPersonalAccessTokenPrincipal({ owner, tokenId: "tok" }))).toBe(true);
    expect(isPersonalAccessTokenPrincipal(owner)).toBe(false);
  });
});

describe("canMintPersonalAccessToken", () => {
  const owner: RealUser = { type: "user", id: "u1", accessRules: ["*"] };

  it("allows an interactive session", () => {
    expect(canMintPersonalAccessToken({ user: owner }).allowed).toBe(true);
  });

  it("refuses a request authenticated by a token", () => {
    const viaPat = toPersonalAccessTokenPrincipal({ owner, tokenId: "tok" });
    expect(canMintPersonalAccessToken({ user: viaPat }).allowed).toBe(false);
  });

  it("refuses a request authenticated by an OAuth (MCP) token", () => {
    const viaOAuth = narrowedPrincipalFromSession({
      writeCeiling: "all",
      session: { userId: "u1", scopes: "*" },
      principal: { base: owner, catalog: ["incident.incident.read"] },
    });
    expect(viaOAuth).toBeDefined();
    if (viaOAuth) {
      expect(canMintPersonalAccessToken({ user: viaOAuth }).allowed).toBe(false);
    }
  });
});
