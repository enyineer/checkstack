import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  logEventToKind,
  logSeverityToKind,
} from "./status-kind";
import {
  ImportantEventTypeSchema,
  SEVERITY_BANDS,
} from ".";

describe("logEventToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of ImportantEventTypeSchema.options) {
      const kind = logEventToKind({ type: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"spike": "degraded", "threshold": "degraded", "silence": "nodata", "silence_recovered": "up", "new_pattern": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(logEventToKind({ type: value as keyof typeof expected })).toBe(kind);
    });
  }
});

describe("logSeverityToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of SEVERITY_BANDS) {
      const kind = logSeverityToKind({ band: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"fatal": "down", "error": "down", "warn": "degraded", "info": "neutral", "debug": "neutral", "trace": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(logSeverityToKind({ band: value as keyof typeof expected })).toBe(kind);
    });
  }
});
