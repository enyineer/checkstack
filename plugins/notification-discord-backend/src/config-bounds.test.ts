import { describe, it, expect } from "bun:test";
import { discordUserConfigSchema, discordConfigSchemaV1 } from "./index";
describe("notification-discord-backend config bounds", () => {
  it("user accepts a valid config", () => {
    expect(discordUserConfigSchema.safeParse({ webhookUrl: "https://discord.com/api/webhooks/1/a" }).success).toBe(true);
  });
  it("user rejects an oversized url", () => {
    expect(discordUserConfigSchema.safeParse({ webhookUrl: `https://${"x".repeat(2100)}.com` }).success).toBe(false);
  });
  it("admin accepts an empty config or a 64 hex character public key only", () => {
    expect(discordConfigSchemaV1.safeParse({}).success).toBe(true);
    expect(discordConfigSchemaV1.safeParse({ publicKey: "a".repeat(64) }).success).toBe(true);
    expect(discordConfigSchemaV1.safeParse({ publicKey: "a".repeat(63) }).success).toBe(false);
    expect(discordConfigSchemaV1.safeParse({ publicKey: "g".repeat(64) }).success).toBe(false);
  });
});
