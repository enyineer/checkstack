import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { createLinkingUserReader } from "./linking-user";

const person: AuthUser = { type: "user", id: "sam", accessRules: [] };
const read = (user: AuthUser | undefined) =>
  createLinkingUserReader({ auth: { authenticate: async () => user } })(
    new Request("http://localhost/api/notification/oauth/x/callback"),
  );

describe("who links a channel", () => {
  it("is the signed-in person", async () => {
    expect(await read(person)).toBe("sam");
  });

  it("is never a connected app or an access token", async () => {
    expect(
      await read({
        ...person,
        credential: { kind: "oauth-token", scopes: [], grantedRules: [], maxEffect: "destructive" },
      }),
    ).toBeUndefined();
    expect(
      await read({ ...person, credential: { kind: "personal-access-token", tokenId: "t1" } }),
    ).toBeUndefined();
    expect(await read(undefined)).toBeUndefined();
  });
});
