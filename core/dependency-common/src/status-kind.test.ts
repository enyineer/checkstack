import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  dependencyStateToKind,
} from "./status-kind";
import {
  DerivedStateSchema,
} from ".";

describe("dependencyStateToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of DerivedStateSchema.options) {
      const kind = dependencyStateToKind({ state: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"down": "down", "degraded": "degraded", "info": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(dependencyStateToKind({ state: value as keyof typeof expected })).toBe(kind);
    });
  }
});
