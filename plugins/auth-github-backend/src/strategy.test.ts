import { describe, expect, it } from "bun:test";
import { githubStrategy } from "./index";

describe("github strategy declaration", () => {
  it("is a better-auth social provider under its persisted id", () => {
    expect(githubStrategy.id).toBe("github");
    expect(githubStrategy.kind).toBe("oauth");
    expect(githubStrategy.oauth).toEqual({ protocol: "social" });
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
});
