import { describe, it, expect } from "bun:test";
import { backstageConfigSchemaV2 } from "./index";

describe("notification-backstage-backend config bounds", () => {
  it("admin accepts a valid config", () => {
    expect(
      backstageConfigSchemaV2.safeParse({ baseUrl: "https://backstage.example.com", token: "t" }).success,
    ).toBe(true);
  });
  it("admin rejects an oversized url", () => {
    expect(backstageConfigSchemaV2.safeParse({ baseUrl: `https://${"x".repeat(2100)}.com` }).success).toBe(false);
  });
  it("admin rejects an oversized token", () => {
    expect(backstageConfigSchemaV2.safeParse({ token: "x".repeat(4097) }).success).toBe(false);
  });
  it("admin rejects an oversized client secret", () => {
    expect(backstageConfigSchemaV2.safeParse({ oauthClientSecret: "x".repeat(1025) }).success).toBe(false);
  });
  it("refuses the client id backstage (Backstage 1.58 refuses to start with it)", () => {
    expect(backstageConfigSchemaV2.safeParse({ oauthClientId: "backstage" }).success).toBe(false);
    expect(backstageConfigSchemaV2.safeParse({ oauthClientId: "checkstack" }).success).toBe(true);
  });
});
