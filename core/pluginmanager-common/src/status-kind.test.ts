import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  installEventStatusToKind,
} from "./status-kind";
import {
  installEventStatusEnum,
} from ".";

describe("installEventStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of installEventStatusEnum.options) {
      const kind = installEventStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"succeeded": "up", "failed": "down", "started": "neutral"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(installEventStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }
});
