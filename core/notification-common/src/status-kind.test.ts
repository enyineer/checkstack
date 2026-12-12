import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  deliveryAttemptToKind,
  subjectStatusToKind,
} from "./status-kind";
import {
  DeliveryAttemptStatusSchema,
  SubjectStatusSchema,
} from ".";

describe("deliveryAttemptToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of DeliveryAttemptStatusSchema.options) {
      const kind = deliveryAttemptToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"success": "up", "failure": "down"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(deliveryAttemptToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});

describe("subjectStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of SubjectStatusSchema.options) {
      const kind = subjectStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"healthy": "up", "degraded": "degraded", "unhealthy": "down", "unknown": "nodata"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(subjectStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});
