import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  deliveryStatusToKind,
} from "./status-kind";
import {
  DeliveryStatusSchema,
} from ".";

describe("deliveryStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of DeliveryStatusSchema.options) {
      const kind = deliveryStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"success": "up", "failed": "down", "retrying": "degraded", "pending": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(deliveryStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});
