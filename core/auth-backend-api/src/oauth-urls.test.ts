import { describe, expect, it } from "bun:test";
import { oauthCallbackUrl } from "./oauth-urls";

describe("oauthCallbackUrl", () => {
  it("is what better-auth serves, for a built-in and a qualified strategy id", () => {
    expect(
      oauthCallbackUrl({ baseUrl: "https://cs.example", strategyId: "github" }),
    ).toBe("https://cs.example/api/auth/callback/github");
    expect(
      oauthCallbackUrl({
        baseUrl: "https://cs.example///",
        strategyId: "acme-sso.oidc",
      }),
    ).toBe("https://cs.example/api/auth/callback/acme-sso.oidc");
  });
});
