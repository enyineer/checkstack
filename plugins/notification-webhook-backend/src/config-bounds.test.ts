import { describe, it, expect } from "bun:test";
import { webhookConfigSchemaV1, webhookUserConfigSchemaV1 } from "./index";
describe("notification-webhook-backend config bounds", () => {
  it("admin accepts a valid config", () => {
    expect(webhookConfigSchemaV1.safeParse({ timeoutSeconds: 10 }).success).toBe(true);
  });
  it("admin rejects a fractional timeout", () => {
    expect(webhookConfigSchemaV1.safeParse({ timeoutSeconds: 1.5 }).success).toBe(false);
  });
  it("admin rejects a timeout above 60", () => {
    expect(webhookConfigSchemaV1.safeParse({ timeoutSeconds: 61 }).success).toBe(false);
  });
  it("user accepts a valid config", () => {
    expect(webhookUserConfigSchemaV1.safeParse({ url: "https://example.com/hook", signingSecret: "s" }).success).toBe(true);
  });
  it("user rejects an oversized url", () => {
    expect(webhookUserConfigSchemaV1.safeParse({ url: `https://${"x".repeat(2100)}.com` }).success).toBe(false);
  });
  it("user rejects an oversized secret", () => {
    expect(webhookUserConfigSchemaV1.safeParse({ url: "https://example.com", signingSecret: "x".repeat(1025) }).success).toBe(false);
  });
});
