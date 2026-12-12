import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  traceEventToKind,
} from "./status-kind";
import {
  ImportantEventTypeSchema,
} from ".";

describe("traceEventToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of ImportantEventTypeSchema.options) {
      const kind = traceEventToKind({ type: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"error_spike": "degraded", "rate_limited": "degraded", "span_cap_exceeded": "degraded", "span_bytes_exceeded": "degraded", "service_cap_exceeded": "degraded", "operation_cap_exceeded": "degraded", "silence": "nodata", "silence_recovered": "up"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(traceEventToKind({ type: value as keyof typeof expected })).toBe(kind);
    });
  }
});
