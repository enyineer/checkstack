import { describe, expect, test } from "bun:test";
import {
  SetPatternMutedSchema,
  isMuteActive,
  validateMuteExpiry,
} from "./pattern-mute";

const now = new Date("2026-12-05T12:00:00Z");

describe("isMuteActive", () => {
  test("an indefinite mute is always active", () => {
    expect(isMuteActive({ until: null, now })).toBe(true);
  });

  test("a mute is active strictly before its expiry", () => {
    expect(
      isMuteActive({ until: new Date("2026-12-05T12:00:01Z"), now }),
    ).toBe(true);
    expect(isMuteActive({ until: now, now })).toBe(false);
    expect(
      isMuteActive({ until: new Date("2026-12-05T11:59:59Z"), now }),
    ).toBe(false);
  });
});

describe("validateMuteExpiry", () => {
  test("no expiry is valid", () => {
    expect(validateMuteExpiry({ until: undefined, now })).toBeNull();
  });

  test("a future expiry is valid, a past or present one is not", () => {
    expect(
      validateMuteExpiry({ until: new Date("2026-12-12T12:00:00Z"), now }),
    ).toBeNull();
    expect(validateMuteExpiry({ until: now, now })).toContain("future");
    expect(
      validateMuteExpiry({ until: new Date("2026-01-01T00:00:00Z"), now }),
    ).toContain("future");
  });
});

describe("SetPatternMutedSchema", () => {
  test("accepts an ISO expiry string and trims the reason", () => {
    const parsed = SetPatternMutedSchema.parse({
      streamId: "s",
      patternId: "p",
      muted: true,
      reason: "  known noisy retry  ",
      until: "2026-12-12T12:00:00Z",
    });
    expect(parsed.reason).toBe("known noisy retry");
    expect(parsed.until).toEqual(new Date("2026-12-12T12:00:00Z"));
  });

  test("rejects an over-long reason", () => {
    const result = SetPatternMutedSchema.safeParse({
      streamId: "s",
      patternId: "p",
      muted: true,
      reason: "x".repeat(501),
    });
    expect(result.success).toBe(false);
  });
});
