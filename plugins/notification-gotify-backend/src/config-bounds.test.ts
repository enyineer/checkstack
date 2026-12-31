import { describe, it, expect } from "bun:test";
import { gotifyConfigSchemaV1, gotifyUserConfigSchema } from "./index";
describe("notification-gotify-backend config bounds", () => {
  it("admin accepts a valid config", () => {
    expect(gotifyConfigSchemaV1.safeParse({ serverUrl: "https://gotify.example.com" }).success).toBe(true);
  });
  it("admin rejects an oversized url", () => {
    expect(gotifyConfigSchemaV1.safeParse({ serverUrl: `https://${"x".repeat(2100)}.com` }).success).toBe(false);
  });
  it("user accepts a valid config", () => {
    expect(gotifyUserConfigSchema.safeParse({ appToken: "abc" }).success).toBe(true);
  });
  it("user rejects an oversized token", () => {
    expect(gotifyUserConfigSchema.safeParse({ appToken: "x".repeat(513) }).success).toBe(false);
  });
});
