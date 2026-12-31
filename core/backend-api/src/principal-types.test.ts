import { describe, expect, it } from "bun:test";
import type { AuthUser, RealUser } from "./types";

/**
 * Type tests (checked by `bun run typecheck`): a principal has a fixed set of
 * fields. With an index signature `user.emial` compiled as `unknown`, and a typo
 * in authorization code read as "not set".
 */
describe("RealUser", () => {
  const user: RealUser = { type: "user", id: "u1", email: "a@example.com", accessRules: ["*"] };

  it("has no property it does not declare", () => {
    // @ts-expect-error a misspelled field is a compile error
    expect(user.emial).toBeUndefined();
    // @ts-expect-error `accessRules`, not `accessRule`
    const typo: RealUser = { type: "user", id: "u1", accessRule: [] };
    expect(typo.accessRules).toBeUndefined();
    const principal: AuthUser = user;
    if (principal.type === "user") {
      // @ts-expect-error narrowing the union does not bring the index back
      expect(principal.teamId).toBeUndefined();
    }
  });

  it("says which token signed the request in", () => {
    const viaToken: RealUser = {
      ...user,
      credential: { kind: "personal-access-token", tokenId: "pat-1" },
    };
    expect(viaToken.credential?.kind).toBe("personal-access-token");
    expect(user.credential).toBeUndefined();
    const oauth: RealUser = {
      ...user,
      // @ts-expect-error an OAuth credential always carries its granted scopes
      credential: { kind: "oauth-token" },
    };
    expect(oauth.credential?.kind).toBe("oauth-token");
  });
});
