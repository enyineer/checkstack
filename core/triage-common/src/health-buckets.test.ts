import { describe, expect, it } from "bun:test";
import {
  TRIAGE_TONE_BUCKETS,
  TRIAGE_TONES_WORST_FIRST,
  countGroupsByTone,
  countTones,
  groupTone,
} from "./health-buckets";

describe("health buckets", () => {
  it("maps a group's worst severity to its bucket tone", () => {
    expect(groupTone({ group: { worstSeverity: "critical" } })).toBe("error");
    expect(groupTone({ group: { worstSeverity: "error" } })).toBe("error");
    expect(groupTone({ group: { worstSeverity: "warn" } })).toBe("warn");
    expect(groupTone({ group: { worstSeverity: "info" } })).toBe("info");
  });

  it("names the buckets Critical, Degraded and Watch", () => {
    expect(
      TRIAGE_TONES_WORST_FIRST.map((tone) => TRIAGE_TONE_BUCKETS[tone].label),
    ).toEqual(["Critical", "Degraded", "Watch"]);
    expect(TRIAGE_TONE_BUCKETS.info.status).toBe("neutral");
  });

  it("counts each group once by its worst tone", () => {
    expect(
      countGroupsByTone({
        groups: [
          { worstSeverity: "critical" },
          { worstSeverity: "error" },
          { worstSeverity: "warn" },
          { worstSeverity: "info" },
        ],
      }),
    ).toEqual({ error: 2, warn: 1, info: 1 });
    expect(countGroupsByTone({ groups: [] })).toEqual({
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
