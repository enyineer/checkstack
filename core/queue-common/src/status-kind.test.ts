import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import { jobStateToKind } from "./status-kind";
import { JobStateSchema } from ".";

describe("jobStateToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of JobStateSchema.options) {
      const kind = jobStateToKind({ state: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"completed": "up", "failed": "down", "active": "neutral", "waiting": "neutral", "pending": "neutral", "delayed": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(jobStateToKind({ state: value as keyof typeof expected })).toBe(kind);
    });
  }
});
