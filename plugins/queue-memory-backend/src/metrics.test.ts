import { describe, expect, it } from "bun:test";
import { queueEnqueuedCounter, queueProcessedCounter } from "./metrics";

describe("in-memory queue metrics", () => {
  it("memoizes each instrument and records without a provider", () => {
    expect(queueEnqueuedCounter()).toBe(queueEnqueuedCounter());
    expect(queueProcessedCounter()).toBe(queueProcessedCounter());
    expect(() => {
      queueEnqueuedCounter().add({ value: 1, attributes: { queue: "health-checks" } });
      queueProcessedCounter().add({ value: 1, attributes: {
        queue: "health-checks",
        status: "completed",
      } });
    }).not.toThrow();
  });
});
