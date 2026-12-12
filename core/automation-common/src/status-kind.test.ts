import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import { runStatusToKind } from "./status-kind";
import { RunStatusSchema } from ".";

describe("runStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of RunStatusSchema.options) {
      const kind = runStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"success": "up", "failed": "down", "waiting": "paused", "pending": "neutral", "running": "neutral", "cancelled": "neutral", "skipped": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(runStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});
