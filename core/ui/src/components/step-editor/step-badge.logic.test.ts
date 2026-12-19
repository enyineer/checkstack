import { describe, expect, it } from "bun:test";
import { describeStepBadge, formatStepDuration } from "./step-badge.logic";

describe("formatStepDuration", () => {
  it("scales from milliseconds to minutes", () => {
    expect(formatStepDuration({ ms: 0 })).toBe("0 seconds");
    expect(formatStepDuration({ ms: 142.4 })).toBe("142 ms");
    expect(formatStepDuration({ ms: 1400 })).toBe("1.4 s");
    expect(formatStepDuration({ ms: 12_000 })).toBe("12 seconds");
    expect(formatStepDuration({ ms: 125_000 })).toBe("2 min 5 s");
    expect(formatStepDuration({ ms: 120_000 })).toBe("2 minutes");
  });

  it("treats bad input as zero", () => {
    expect(formatStepDuration({ ms: -5 })).toBe("0 seconds");
    expect(formatStepDuration({ ms: Number.NaN })).toBe("0 seconds");
  });
});

describe("describeStepBadge", () => {
  it("shows status, duration and variable count for a passed step", () => {
    const badge = describeStepBadge({ status: "passed", durationMs: 142, variableCount: 3 });
    expect(badge.status).toBe("up");
    expect(badge.parts).toEqual(["Passed", "142 ms", "3 variables"]);
    expect(badge.accessibleLabel).toBe("Last run: passed, 142 ms, 3 variables");
  });

  it("uses the singular and hides a zero count", () => {
    expect(describeStepBadge({ status: "passed", variableCount: 1 }).parts).toEqual([
      "Passed",
      "1 variable",
    ]);
    expect(describeStepBadge({ status: "passed", variableCount: 0 }).parts).toEqual([
      "Passed",
    ]);
  });

  it("shows no duration for a step that did not run", () => {
    expect(describeStepBadge({ status: "skipped", durationMs: 50 }).parts).toEqual([
      "Skipped",
    ]);
    expect(describeStepBadge({ status: "notRun" })).toMatchObject({
      status: "nodata",
      parts: ["Not run"],
    });
  });

  it("maps a failed step to the down status", () => {
    expect(describeStepBadge({ status: "failed", durationMs: 2000 })).toMatchObject({
      status: "down",
      parts: ["Failed", "2.0 s"],
    });
  });
});
