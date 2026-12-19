import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  metricEventToKind,
} from "./status-kind";
import {
  ImportantEventTypeSchema,
} from ".";

describe("metricEventToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of ImportantEventTypeSchema.options) {
      const kind = metricEventToKind({ type: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"scrape_failing": "down", "series_cap": "degraded", "silence": "nodata", "silence_recovered": "up"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(metricEventToKind({ type: value as keyof typeof expected })).toBe(kind);
    });
  }
});
