import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  anomalyStateToKind,
} from "./status-kind";
import {
  AnomalyStateSchema,
} from ".";

describe("anomalyStateToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of AnomalyStateSchema.options) {
      const kind = anomalyStateToKind({ state: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"anomaly": "degraded", "suspicious": "neutral", "recovered": "up"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(anomalyStateToKind({ state: value as keyof typeof expected })).toBe(kind);
    });
  }
});
