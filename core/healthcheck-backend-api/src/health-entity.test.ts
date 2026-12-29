import { describe, expect, it } from "bun:test";
import { classifyHealthChange } from "./health-entity";

type Status = "healthy" | "degraded" | "unhealthy" | "unknown";

describe("classifyHealthChange", () => {
  const classify = (prev: Status | null, next: Status | null) => {
    const { degraded, recovered } = classifyHealthChange({
      id: "shop",
      prev: prev && { status: prev },
      next: next && { status: next },
    } as Parameters<typeof classifyHealthChange>[0]);
    return degraded ? "down" : recovered ? "up" : "none";
  };

  it.each<[Status | null, Status | null, "down" | "up" | "none"]>([
    ["healthy", "degraded", "down"],
    ["healthy", "unhealthy", "down"],
    ["unknown", "unhealthy", "down"],
    ["degraded", "unhealthy", "none"],
    ["unhealthy", "degraded", "none"],
    ["unhealthy", "healthy", "up"],
    ["unhealthy", "unknown", "up"],
    ["unknown", "healthy", "up"],
    // Nothing measures it any more: that is no outage.
    ["healthy", "unknown", "none"],
    [null, "unhealthy", "none"],
    ["unhealthy", null, "none"],
  ])("%p to %p is %s", (prev, next, expected) => {
    expect(classify(prev, next)).toBe(expected);
  });
});
