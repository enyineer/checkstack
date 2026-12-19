import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  maintenanceStatusToKind,
} from "./status-kind";
import {
  MaintenanceStatusEnum,
} from ".";

describe("maintenanceStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of MaintenanceStatusEnum.options) {
      const kind = maintenanceStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"scheduled": "neutral", "in_progress": "maintenance", "completed": "neutral", "cancelled": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(maintenanceStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});
