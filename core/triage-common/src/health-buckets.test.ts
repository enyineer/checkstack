import { describe, expect, it } from "bun:test";
import {
  TRIAGE_TONE_BUCKETS,
  TRIAGE_TONES_WORST_FIRST,
  countTones,
  groupTone,
  statusTone,
} from "./health-buckets";

describe("health buckets", () => {
  it("buckets a group by its STATUS, not its severity", () => {
    // The one-status bug: a major incident is severity `error` but status
    // `degraded`, so it counts as Degraded, never Critical.
    expect(groupTone({ group: { status: "degraded", worstSeverity: "error" } })).toBe(
      "warn",
    );
    expect(groupTone({ group: { status: "down", worstSeverity: "critical" } })).toBe(
      "error",
    );
    expect(groupTone({ group: { status: "down", worstSeverity: "error" } })).toBe(
      "error",
    );
    expect(
      groupTone({ group: { status: "maintenance", worstSeverity: "info" } }),
    ).toBe("info");
  });

  it("falls back to the severity only for a group with no status", () => {
    // A group whose issues are all neutral (a minor incident) carries no
    // status; its neutral severity tone decides.
    expect(groupTone({ group: { status: null, worstSeverity: "info" } })).toBe("info");
  });

  it("buckets a resolved status kind", () => {
    expect(statusTone({ status: "down" })).toBe("error");
    expect(statusTone({ status: "degraded" })).toBe("warn");
    expect(statusTone({ status: "nodata" })).toBe("warn");
    expect(statusTone({ status: "maintenance" })).toBe("info");
    expect(statusTone({ status: "paused" })).toBe("info");
    expect(statusTone({ status: "up" })).toBe("info");
  });

  it("names the buckets Down, Degraded and Watch", () => {
    expect(
      TRIAGE_TONES_WORST_FIRST.map((tone) => TRIAGE_TONE_BUCKETS[tone].label),
    ).toEqual(["Down", "Degraded", "Watch"]);
    expect(TRIAGE_TONE_BUCKETS.info.status).toBe("neutral");
  });

  it("counts each group once by its worst tone", () => {
    expect(
      countTones({
        tones: [
          groupTone({ group: { status: "down", worstSeverity: "critical" } }),
          groupTone({ group: { status: "down", worstSeverity: "error" } }),
          groupTone({ group: { status: "degraded", worstSeverity: "warn" } }),
          groupTone({ group: { status: null, worstSeverity: "info" } }),
        ],
      }),
    ).toEqual({ error: 2, warn: 1, info: 1 });
    expect(countTones({ tones: [] })).toEqual({
      error: 0,
      warn: 0,
      info: 0,
    });
    expect(countTones({ tones: ["warn", "warn"] })).toEqual({
      error: 0,
      warn: 2,
      info: 0,
    });
  });
});
