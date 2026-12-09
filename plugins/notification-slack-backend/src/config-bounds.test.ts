import { describe, it, expect } from "bun:test";
import { slackUserConfigSchema, slackConfigSchemaV1 } from "./index";
describe("notification-slack-backend config bounds", () => {
  it("user accepts a valid config", () => {
    expect(slackUserConfigSchema.safeParse({ webhookUrl: "https://hooks.slack.com/services/a" }).success).toBe(true);
  });
  it("user rejects an oversized url", () => {
    expect(slackUserConfigSchema.safeParse({ webhookUrl: `https://${"x".repeat(2100)}.com` }).success).toBe(false);
  });
  it("user accepts an optional channel id and rejects an oversized one", () => {
    const webhookUrl = "https://hooks.slack.com/services/a";
    expect(slackUserConfigSchema.safeParse({ webhookUrl, channelId: "C0123" }).success).toBe(true);
    expect(slackUserConfigSchema.safeParse({ webhookUrl, channelId: "C".repeat(65) }).success).toBe(false);
  });
  it("admin bounds the optional secrets", () => {
    expect(slackConfigSchemaV1.safeParse({}).success).toBe(true);
    expect(slackConfigSchemaV1.safeParse({ signingSecret: "s", botToken: "xoxb-1" }).success).toBe(true);
    expect(slackConfigSchemaV1.safeParse({ signingSecret: "s".repeat(257) }).success).toBe(false);
    expect(slackConfigSchemaV1.safeParse({ botToken: "x".repeat(513) }).success).toBe(false);
  });
});
