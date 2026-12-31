import { describe, it, expect } from "bun:test";
import { InMemoryCachePlugin } from "./plugin";

describe("in-memory cache config bounds", () => {
  const plugin = new InMemoryCachePlugin();
  it("accepts the defaults", () => {
    expect(plugin.config.schema.safeParse({}).success).toBe(true);
  });
  it("rejects fractional or out-of-range values", () => {
    expect(plugin.config.schema.safeParse({ maxEntries: 0 }).success).toBe(false);
    expect(plugin.config.schema.safeParse({ maxEntries: 10_000_001 }).success).toBe(false);
    expect(plugin.config.schema.safeParse({ sweepIntervalMs: 3_600_001 }).success).toBe(false);
    expect(plugin.config.schema.safeParse({ sweepIntervalMs: 1.5 }).success).toBe(false);
  });
  it("uses a sentence-case display name", () => {
    expect(plugin.label).toBe("In-memory cache");
  });
});
