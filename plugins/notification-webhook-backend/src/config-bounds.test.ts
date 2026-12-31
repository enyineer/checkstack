import { describe, it, expect } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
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

describe("notification-webhook-backend config hints", () => {
  it("edits the timeout as a duration stored in whole seconds", () => {
    const json = toJsonSchema(webhookConfigSchemaV1) as {
      properties: { timeoutSeconds: Record<string, unknown> };
    };
    expect(json.properties.timeoutSeconds["x-duration"]).toMatchObject({
      storedAs: "s",
      min: "1s",
      max: "1m",
    });
    expect(webhookConfigSchemaV1.parse({}).timeoutSeconds).toBe(10);
  });
  it("admin rejects a zero timeout", () => {
    expect(webhookConfigSchemaV1.safeParse({ timeoutSeconds: 0 }).success).toBe(false);
  });
});
