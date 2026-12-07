import { describe, expect, it } from "bun:test";
import {
  severityTone,
  severityPillClass,
  severityStripeClass,
} from "./severityTone";

describe("severityTone", () => {
  it("maps each incident severity to its canonical tone (matching badges.logic)", () => {
    expect(severityTone("critical")).toBe("down");
    expect(severityTone("major")).toBe("warn");
    expect(severityTone("minor")).toBe("info");
  });

  it("does NOT render minor as the neutral grey 'unknown' tone (regression)", () => {
    expect(severityTone("minor")).not.toBe("unknown");
    expect(severityPillClass("minor")).not.toContain("bg-status-unknown");
    expect(severityStripeClass("minor")).not.toContain("bg-status-unknown");
  });

  it("renders minor as neutral (muted text, neutral rule, no hue)", () => {
    expect(severityPillClass("minor")).toBe("text-muted-foreground");
    expect(severityStripeClass("minor")).toBe("bg-border");
  });

  it("falls back to the unknown tone for unrecognized severities (neutral rule)", () => {
    expect(severityTone("weird")).toBe("unknown");
    expect(severityStripeClass("weird")).toBe("bg-border");
  });
});
