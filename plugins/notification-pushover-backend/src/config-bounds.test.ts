import { describe, it, expect } from "bun:test";
import { pushoverConfigSchemaV1, pushoverUserConfigSchema } from "./index";
describe("notification-pushover-backend config bounds", () => {
  it("admin accepts a valid config", () => {
    expect(pushoverConfigSchemaV1.safeParse({ apiToken: "t" }).success).toBe(true);
  });
  it("admin rejects an oversized token", () => {
    expect(pushoverConfigSchemaV1.safeParse({ apiToken: "x".repeat(513) }).success).toBe(false);
  });
  it("user accepts a valid config", () => {
    expect(pushoverUserConfigSchema.safeParse({ userKey: "k" }).success).toBe(true);
  });
  it("user rejects an oversized key", () => {
    expect(pushoverUserConfigSchema.safeParse({ userKey: "x".repeat(513) }).success).toBe(false);
  });
});
