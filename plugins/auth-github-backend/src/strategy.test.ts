import { describe, expect, it } from "bun:test";
import { isBuiltInOAuthProvider } from "@checkstack/auth-backend-api/host";
import { githubStrategy } from "./index";

describe("github strategy declaration", () => {
  it("uses better-auth's built-in provider under its persisted id", () => {
    expect(githubStrategy.id).toBe("github");
    expect(githubStrategy.kind).toBe("oauth");
    const definition = githubStrategy.oauth;
    expect(definition && isBuiltInOAuthProvider({ definition })).toBe(true);
    expect(githubStrategy.clientFlow).toBeUndefined();
  });

  it("keeps its v1 -> v2 migration so stored configs survive", async () => {
    expect(githubStrategy.config.version).toBe(2);
    const migrated = await githubStrategy.config.parseAssumingV1({
      enabled: true,
      clientId: "0123456789abcdef0123",
      clientSecret: "secret",
    });
    expect(migrated).toEqual({
      clientId: "0123456789abcdef0123",
      clientSecret: "secret",
    });
  });

  it("serves the callback and homepage URLs from the instance base URL", async () => {
    const setup = await githubStrategy.setup?.({
      baseUrl: "https://cs.example/",
    });
    expect(setup?.urls.map((u) => [u.id, u.url])).toEqual([
      ["callback", "https://cs.example/api/auth/callback/github"],
      ["homepage", "https://cs.example"],
    ]);
  });

  it("is set up only with a client id and a secret, although both are optional", () => {
    const isConfigured = githubStrategy.isConfigured;
    expect(isConfigured?.({ config: {} })).toBe(false);
    expect(isConfigured?.({ config: { clientId: "id" } })).toBe(false);
    expect(isConfigured?.({ config: { clientId: "id", clientSecret: "s" } })).toBe(true);
  });
});
