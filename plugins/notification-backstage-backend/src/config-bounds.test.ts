import { describe, it, expect } from "bun:test";
import { backstageConfigSchemaV1, userConfigSchemaV1 } from "./index";
describe("notification-backstage-backend config bounds", () => {
  it("admin accepts a valid config", () => {
    expect(backstageConfigSchemaV1.safeParse({ baseUrl: "https://backstage.example.com", token: "t" }).success).toBe(true);
  });
  it("admin rejects an oversized url", () => {
    expect(backstageConfigSchemaV1.safeParse({ baseUrl: `https://${"x".repeat(2100)}.com` }).success).toBe(false);
  });
  it("admin rejects an oversized token", () => {
    expect(backstageConfigSchemaV1.safeParse({ token: "x".repeat(4097) }).success).toBe(false);
  });
  it("user accepts a valid config", () => {
    expect(userConfigSchemaV1.safeParse({ entityRef: "user:default/a" }).success).toBe(true);
  });
  it("user rejects an oversized entity ref", () => {
    expect(userConfigSchemaV1.safeParse({ entityRef: "x".repeat(513) }).success).toBe(false);
  });
});
