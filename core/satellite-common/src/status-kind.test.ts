import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  satelliteStatusToKind,
} from "./status-kind";
import {
  SatelliteStatusSchema,
} from ".";

describe("satelliteStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of SatelliteStatusSchema.options) {
      const kind = satelliteStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"online": "up", "offline": "down"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(satelliteStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});
