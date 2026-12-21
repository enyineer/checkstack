import { describe, expect, it } from "bun:test";
import { getConfigMeta } from "@checkstack/common";
import { baseStrategyConfigSchema } from "./base-strategy-config";

describe("baseStrategyConfigSchema timeout", () => {
  it("defaults to 30 seconds", () => {
    expect(baseStrategyConfigSchema.parse({}).timeout).toBe(30_000);
  });
  it("accepts 100 ms to 10 minutes and rejects values outside", () => {
    expect(baseStrategyConfigSchema.parse({ timeout: 600_000 }).timeout).toBe(600_000);
    expect(baseStrategyConfigSchema.safeParse({ timeout: 600_001 }).success).toBe(false);
    expect(baseStrategyConfigSchema.safeParse({ timeout: 99 }).success).toBe(false);
  });
  it("is edited as a friendly duration, never as raw milliseconds", () => {
    const meta = getConfigMeta(baseStrategyConfigSchema.shape.timeout);
    expect(meta?.["x-duration"]).toBeDefined();
    const description = baseStrategyConfigSchema.shape.timeout.description ?? "";
    expect(description).not.toMatch(/\bms\b|millisecond/i);
  });
});
