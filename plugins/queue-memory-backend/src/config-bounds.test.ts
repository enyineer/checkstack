import { describe, it, expect } from "bun:test";
import { InMemoryQueuePlugin } from "./plugin";

describe("in-memory queue config bounds", () => {
  const schema = new InMemoryQueuePlugin().configSchema;
  it("accepts the defaults", () => {
    expect(schema.safeParse({}).success).toBe(true);
  });
  it("rejects fractional or out-of-range counts", () => {
    expect(schema.safeParse({ concurrency: 1.5 }).success).toBe(false);
    expect(schema.safeParse({ concurrency: 101 }).success).toBe(false);
    expect(schema.safeParse({ maxQueueSize: 10_000_001 }).success).toBe(false);
    expect(schema.safeParse({ heartbeatIntervalMs: 3_600_001 }).success).toBe(false);
  });
  it("uses a sentence-case display name", () => {
    expect(new InMemoryQueuePlugin().displayName).toBe("In-memory queue");
  });
});
