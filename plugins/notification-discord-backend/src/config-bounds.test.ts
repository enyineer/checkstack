import { describe, it, expect } from "bun:test";
import { discordUserConfigSchema } from "./index";
describe("notification-discord-backend config bounds", () => {
  it("user accepts a valid config", () => {
    expect(discordUserConfigSchema.safeParse({ webhookUrl: "https://discord.com/api/webhooks/1/a" }).success).toBe(true);
  });
  it("user rejects an oversized url", () => {
    expect(discordUserConfigSchema.safeParse({ webhookUrl: `https://${"x".repeat(2100)}.com` }).success).toBe(false);
  });
});
