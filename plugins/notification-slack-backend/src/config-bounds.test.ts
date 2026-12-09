import { describe, it, expect } from "bun:test";
import { slackUserConfigSchema } from "./index";
describe("notification-slack-backend config bounds", () => {
  it("user accepts a valid config", () => {
    expect(slackUserConfigSchema.safeParse({ webhookUrl: "https://hooks.slack.com/services/a" }).success).toBe(true);
  });
  it("user rejects an oversized url", () => {
    expect(slackUserConfigSchema.safeParse({ webhookUrl: `https://${"x".repeat(2100)}.com` }).success).toBe(false);
  });
});
