import { describe, expect, it } from "bun:test";
import { githubCallbackUrl, githubSetupUrls, testGithubConfig } from "./test-config";

const ID = "0123456789abcdef0123";
const SECRET = "0123456789abcdef0123456789abcdef01234567";

describe("testGithubConfig", () => {
  it("passes well-formed credentials and says it checked the format only", () => {
    const result = testGithubConfig({ config: { clientId: ID, clientSecret: SECRET } });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("Checked format only");
    expect(result.message).toContain("look like");
  });

  it("accepts the GitHub App client id shapes", () => {
    for (const clientId of ["Iv1.0123456789abcdef", "Iv23liAbCdEfGhIjKlMn"]) {
      expect(testGithubConfig({ config: { clientId, clientSecret: SECRET } }).message).toContain("look like");
    }
  });

  it("flags an unusual shape but still passes", () => {
    const result = testGithubConfig({ config: { clientId: "short", clientSecret: SECRET } });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("client ID has an unusual shape");
    const both = testGithubConfig({ config: { clientId: "short", clientSecret: "nope" } });
    expect(both.message).toContain("client ID and client secret have an unusual shape");
  });

  it("fails on a missing value, naming it", () => {
    expect(testGithubConfig({ config: { clientSecret: SECRET } })).toMatchObject({ ok: false });
    expect(testGithubConfig({ config: { clientSecret: SECRET } }).message).toContain("client ID");
    expect(testGithubConfig({ config: { clientId: ID, clientSecret: "  " } }).message).toContain("client secret");
    expect(testGithubConfig({ config: {} }).message).toContain("client ID and client secret");
  });

  it("fails on pasted whitespace", () => {
    expect(testGithubConfig({ config: { clientId: `${ID}\n`, clientSecret: SECRET } }).ok).toBe(false);
    expect(testGithubConfig({ config: { clientId: ID, clientSecret: ` ${SECRET}` } }).ok).toBe(false);
  });

  it("never echoes the secret", () => {
    expect(JSON.stringify(testGithubConfig({ config: { clientId: ID, clientSecret: SECRET } }))).not.toContain(SECRET);
  });
});

describe("githubSetupUrls", () => {
  it("builds the better-auth callback under the base URL", () => {
    expect(githubCallbackUrl({ baseUrl: "https://cs.example.com/" })).toBe(
      "https://cs.example.com/api/auth/callback/github",
    );
    const urls = githubSetupUrls({ baseUrl: "https://cs.example.com" });
    expect(urls.map((url) => [url.id, url.url])).toEqual([
      ["callback", "https://cs.example.com/api/auth/callback/github"],
      ["homepage", "https://cs.example.com"],
    ]);
  });
});
