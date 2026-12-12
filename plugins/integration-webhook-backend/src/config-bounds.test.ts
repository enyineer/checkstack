import { describe, it, expect } from "bun:test";
import { webhookSendConfigSchema } from "./automations";

describe("webhook send config bounds", () => {
  const base = { url: "https://example.com/hook" };
  it("accepts a minimal config", () => {
    expect(webhookSendConfigSchema.safeParse(base).success).toBe(true);
  });
  it("rejects an oversized url, body and too many headers", () => {
    expect(webhookSendConfigSchema.safeParse({ url: `https://${"x".repeat(2100)}.com` }).success).toBe(false);
    expect(webhookSendConfigSchema.safeParse({ ...base, body: "x".repeat(10_485_761) }).success).toBe(false);
    expect(
      webhookSendConfigSchema.safeParse({
        ...base,
        customHeaders: Array.from({ length: 101 }, () => ({ name: "X", value: "v" })),
      }).success,
    ).toBe(false);
  });
  it("rejects retry status codes outside the HTTP range", () => {
    expect(webhookSendConfigSchema.safeParse({ ...base, retryOnStatus: [429, 503] }).success).toBe(true);
    expect(webhookSendConfigSchema.safeParse({ ...base, retryOnStatus: [99] }).success).toBe(false);
    expect(webhookSendConfigSchema.safeParse({ ...base, retryOnStatus: [600] }).success).toBe(false);
    expect(webhookSendConfigSchema.safeParse({ ...base, retryOnStatus: [429.5] }).success).toBe(false);
  });
});
