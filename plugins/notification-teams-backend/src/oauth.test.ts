import { describe, expect, it } from "bun:test";
import { teamsStrategy } from "./index";

const oauth = teamsStrategy.oauth!;

function idToken(claims: Record<string, unknown>): string {
  return `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
}

describe("Microsoft Teams OAuth link", () => {
  it("is declared as an OAuth channel with typed, async-capable config accessors", async () => {
    expect(teamsStrategy.contactResolution).toEqual({ type: "oauth-link" });
    expect(teamsStrategy.capabilities).toMatchObject({
      oauth: true,
      digest: true,
    });
    expect(
      await oauth.client({
        config: { tenantId: "t", clientId: "id", clientSecret: "s" },
      }),
    ).toEqual({ clientId: "id", clientSecret: "s" });
    expect(await oauth.client({ config: {} as never })).toEqual({
      clientId: "",
      clientSecret: "",
    });
  });

  it("returns the object id and the display name from the id token", () => {
    expect(
      oauth.parseTokenResponse({
        response: {
          id_token: idToken({ oid: "oid-1", name: "Jane Doe", sub: "sub-1" }),
        },
      }),
    ).toEqual({ externalId: "oid-1", displayName: "Jane Doe" });
  });

  it("falls back to the sub claim of the response, then to empty, without throwing on a bad token", () => {
    expect(
      oauth.parseTokenResponse({ response: { sub: "sub-9" } }).externalId,
    ).toBe("sub-9");
    expect(
      oauth.parseTokenResponse({ response: { id_token: "not-a-jwt" } })
        .externalId,
    ).toBe("");
    expect(
      oauth.parseTokenResponse({ response: { id_token: "a.%%%.c" } })
        .externalId,
    ).toBe("");
  });
});
