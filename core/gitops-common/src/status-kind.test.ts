import { describe, expect, it } from "bun:test";
import { statusOrNeutralSchema } from "@checkstack/common";
import {
  provenanceStatusToKind,
} from "./status-kind";
import {
  provenanceStatusSchema,
} from ".";

describe("provenanceStatusToKind", () => {
  it("maps every value to a status kind or neutral", () => {
    for (const value of provenanceStatusSchema.options) {
      const kind = provenanceStatusToKind({ status: value });
      expect(statusOrNeutralSchema.safeParse(kind).success).toBe(true);
    }
  });

  const expected = {"synced": "up", "error": "down", "orphaned": "degraded"} as const;
  for (const [value, kind] of Object.entries(expected)) {
    it(`${value} -> ${kind}`, () => {
      expect(provenanceStatusToKind({ status: value as keyof typeof expected })).toBe(kind);
    });
  }

  it("never synced is no data", () => {
    expect(provenanceStatusToKind({ status: undefined })).toBe("nodata");
  });
});
