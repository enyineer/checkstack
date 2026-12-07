import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  spanStatusToKind,
} from "./status-kind";
import {
  TelemetrySpanStatusCodeSchema,
} from ".";

describe("spanStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of TelemetrySpanStatusCodeSchema.options) {
      const kind = spanStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"error": "down", "ok": "up", "unset": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(spanStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});
