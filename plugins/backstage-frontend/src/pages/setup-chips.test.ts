import { describe, expect, it } from "bun:test";

import { chipToneClass } from "./setup-chips";

describe("chipToneClass", () => {
  it("renders a zero count neutral, never as a warning", () => {
    const neutral = chipToneClass({ count: 0, tone: "warn" });
    expect(neutral).toContain("text-muted-foreground");
    expect(neutral).not.toContain("status-degraded");
    expect(neutral).not.toContain("status-down");
    expect(chipToneClass({ count: 0, tone: "down" })).toBe(neutral);
  });

  it("uses the given tone once the count is non-zero", () => {
    expect(chipToneClass({ count: 2, tone: "warn" })).toContain("text-status-degraded-text");
    expect(chipToneClass({ count: 1, tone: "down" })).toContain("text-status-down-text");
    expect(chipToneClass({ count: 3, tone: "ok" })).toContain("text-status-up-text");
  });

  it("stays muted for a neutral tone at any value", () => {
    expect(chipToneClass({ count: 0, tone: "neutral" })).toContain("text-muted-foreground");
    expect(chipToneClass({ count: 5, tone: "neutral" })).toContain("text-muted-foreground");
  });
});
