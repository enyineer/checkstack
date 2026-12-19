import { describe, expect, it } from "bun:test";
import { resolveSamlBaseUrl, samlAcsUrl, samlSetupUrls } from "./urls";

describe("resolveSamlBaseUrl", () => {
  it("prefers PUBLIC_URL, then BASE_URL, then the given base, then localhost", () => {
    expect(resolveSamlBaseUrl({ baseUrl: "https://b", env: { PUBLIC_URL: "https://p", BASE_URL: "https://e" } })).toBe("https://p");
    expect(resolveSamlBaseUrl({ baseUrl: "https://b", env: { BASE_URL: "https://e" } })).toBe("https://e");
    expect(resolveSamlBaseUrl({ baseUrl: "https://b", env: {} })).toBe("https://b");
    expect(resolveSamlBaseUrl({ env: {} })).toBe("http://localhost:3000");
  });

  it("drops trailing slashes", () => {
    expect(resolveSamlBaseUrl({ env: { BASE_URL: "https://x.example.com//" } })).toBe("https://x.example.com");
  });
});

describe("samlSetupUrls", () => {
  it("lists the ACS URL the real sign-in builds, and the SP metadata URL", () => {
    const previous = { PUBLIC_URL: process.env.PUBLIC_URL, BASE_URL: process.env.BASE_URL };
    delete process.env.PUBLIC_URL;
    process.env.BASE_URL = "https://cs.example.com";
    try {
      const urls = samlSetupUrls({ baseUrl: "https://ignored" });
      expect(urls.find((url) => url.id === "acs")?.url).toBe(samlAcsUrl({ baseUrl: "https://cs.example.com" }));
      expect(urls.find((url) => url.id === "metadata")?.url).toBe("https://cs.example.com/api/auth-saml/saml/metadata");
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
