import { describe, it, expect } from "bun:test";
import { webexConfigSchemaV1, webexUserConfigSchema } from "./index";
describe("notification-webex-backend config bounds", () => {
  it("admin accepts a valid config", () => {
    expect(webexConfigSchemaV1.safeParse({ botToken: "t" }).success).toBe(true);
  });
  it("admin rejects an oversized token", () => {
    expect(webexConfigSchemaV1.safeParse({ botToken: "x".repeat(4097) }).success).toBe(false);
  });
  it("user accepts a valid config", () => {
    expect(webexUserConfigSchema.safeParse({ personId: "p" }).success).toBe(true);
  });
  it("user rejects an empty person id", () => {
    expect(webexUserConfigSchema.safeParse({ personId: "" }).success).toBe(false);
  });
  it("user rejects an oversized person id", () => {
    expect(webexUserConfigSchema.safeParse({ personId: "x".repeat(513) }).success).toBe(false);
  });
});
