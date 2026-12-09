import { describe, expect, it } from "bun:test";
import {
  severityStatus,
  severityPillClass,
} from "./severityStatus";

describe("severityStatus", () => {
  it("maps each incident severity to its canonical status (matching badges.logic)", () => {
    expect(severityStatus("critical")).toBe("down");
    expect(severityStatus("major")).toBe("degraded");
    expect(severityStatus("minor")).toBe("neutral");
  });

  it("does NOT render minor as the grey 'nodata' status (regression)", () => {
    expect(severityStatus("minor")).not.toBe("nodata");
    expect(severityPillClass("minor")).not.toContain("bg-status-unknown");
  });

  it("renders minor as neutral (muted text, no hue)", () => {
    expect(severityPillClass("minor")).toBe("text-muted-foreground");
  });

  it("falls back to the nodata status for unrecognized severities", () => {
    expect(severityStatus("weird")).toBe("nodata");
    expect(severityPillClass("weird")).toBe("text-status-nodata-text");
  });
});
