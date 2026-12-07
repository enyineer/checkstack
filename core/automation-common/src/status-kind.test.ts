import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  runStatusToKind,
  stepStatusToKind,
  automationStatusToKind,
} from "./status-kind";
import {
  RunStatusSchema,
  StepStatusSchema,
  AutomationStatusSchema,
} from ".";

describe("runStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of RunStatusSchema.options) {
      const kind = runStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"success": "up", "failed": "down", "waiting": "paused", "pending": "neutral", "running": "neutral", "cancelled": "neutral", "skipped": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(runStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});

describe("stepStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of StepStatusSchema.options) {
      const kind = stepStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"success": "up", "failed": "down", "waiting": "paused", "pending": "neutral", "running": "neutral", "skipped": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(stepStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});

describe("automationStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of AutomationStatusSchema.options) {
      const kind = automationStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"enabled": "neutral", "disabled": "paused"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(automationStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});
