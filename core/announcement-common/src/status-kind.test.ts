import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  announcementSeverityToKind,
} from "./status-kind";
import {
  AnnouncementSeverityEnum,
} from ".";

describe("announcementSeverityToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of AnnouncementSeverityEnum.options) {
      const kind = announcementSeverityToKind({ severity: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"critical": "down", "warning": "degraded", "info": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(announcementSeverityToKind({ severity: value as keyof typeof expected })).toBe(kind);
    });
  }
});
