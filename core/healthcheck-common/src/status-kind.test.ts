import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  healthStatusToKind,
} from "./status-kind";
import {
  SystemHealthStatusSchema,
} from ".";

describe("healthStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of SystemHealthStatusSchema.options) {
      const kind = healthStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"healthy": "up", "degraded": "degraded", "unhealthy": "down", "unknown": "nodata"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(healthStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }

  it("a paused configuration overrides the run status", () => {
    expect(healthStatusToKind({ status: "unhealthy", paused: true })).toBe("paused");
  });
});
