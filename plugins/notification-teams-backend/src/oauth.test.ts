import { describe, expect, it } from "bun:test";
import { resolveNotificationInstructions } from "@checkstack/notification-backend-api";
import { teamsStrategy } from "./index";

const oauth = teamsStrategy.oauth!;
const config = { tenantId: "t", clientId: "id", clientSecret: "s" };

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
    expect(await oauth.client({ config })).toEqual({ clientId: "id", clientSecret: "s" });
  });

  it("asks for an ID token, without which nobody can be identified", () => {
    expect(oauth.scopes).toContain("openid");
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

  it("refuses a response that names no person", () => {
    for (const response of [
      {},
      { sub: "sub-9" },
      { id_token: "not-a-jwt" },
      { id_token: "a.%%%.c" },
      { id_token: idToken({ sub: "sub-1" }) },
      { id_token: idToken({ oid: "" }) },
    ]) {
      expect(() => oauth.parseTokenResponse({ response })).toThrow("who signed in");
    }
  });

  it("tells the admin the redirect URI the platform really serves", () => {
    const text = resolveNotificationInstructions({
      instructions: teamsStrategy.adminInstructions,
      publicBaseUrl: "https://checkstack.example.com",
    });
    expect(text).toContain(
      "https://checkstack.example.com/api/notification/oauth/notification-teams.teams/callback",
    );
  });
});
