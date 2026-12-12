import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  publicStatusToKind,
} from "./status-kind";
import {
  PublicStatusSchema,
} from ".";

describe("publicStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of PublicStatusSchema.options) {
      const kind = publicStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"operational": "up", "degraded": "degraded", "partial_outage": "degraded", "major_outage": "down", "maintenance": "maintenance", "unknown": "nodata"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(publicStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});
