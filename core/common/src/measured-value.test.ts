import { describe, expect, test } from "bun:test";
import { MeasuredValueSchema, measuredValueText } from "./measured-value";

describe("measuredValueText", () => {
  test("a number has separators, a unit and, for a change, its sign", () => {
    expect(measuredValueText({ value: { type: "number", value: 1240 } })).toBe("1,240");
    expect(measuredValueText({ value: { type: "number", value: 86, unit: "jobs", signed: true } })).toBe(
      "+86 jobs",
    );
    expect(measuredValueText({ value: { type: "number", value: 98.5, unit: "%" } })).toBe("98.5%");
  });

  test("a time on a server names UTC", () => {
    expect(measuredValueText({ value: { type: "time", at: "2026-12-21T14:44:47Z" } })).toBe(
      "Dec 21, 2026, 2:44 PM UTC",
    );
  });

  test("a duration uses the shared style", () => {
    expect(measuredValueText({ value: { type: "duration", ms: 90_000 } })).toBe("1 min 30 s");
  });

  test("text stored before values had a type stays as it is", () => {
    expect(measuredValueText({ value: "786 s" })).toBe("786 s");
  });

  test("a time without a zone is refused", () => {
    expect(MeasuredValueSchema.safeParse({ type: "time", at: "2026-12-21 14:44" }).success).toBe(false);
  });
});
