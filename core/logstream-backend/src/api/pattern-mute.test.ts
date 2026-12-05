import { describe, expect, test } from "bun:test";
import { mapPatternMute, planPatternMute } from "./pattern-mute";

const now = new Date("2026-12-05T12:00:00Z");
const actor = { type: "user" as const, id: "u1", name: "Ada" };

describe("planPatternMute", () => {
  test("mute records who, when, the trimmed reason and the expiry", () => {
    const until = new Date("2026-12-12T12:00:00Z");
    const plan = planPatternMute({
      input: { muted: true, reason: "known flaky retry", until },
      actor,
      now,
    });
    expect(plan).toEqual({
      ok: true,
      columns: {
        mutedAt: now,
        mutedBy: actor,
        mutedReason: "known flaky retry",
        mutedUntil: until,
      },
      engineMute: { untilMs: until.getTime() },
    });
  });

  test("mute without reason or expiry is indefinite", () => {
    const plan = planPatternMute({ input: { muted: true }, actor, now });
    expect(plan.ok && plan.columns.mutedReason).toBeNull();
    expect(plan.ok && plan.columns.mutedUntil).toBeNull();
    expect(plan.ok && plan.engineMute).toEqual({ untilMs: null });
  });

  test("an empty reason is stored as null", () => {
    const plan = planPatternMute({ input: { muted: true, reason: "" }, actor, now });
    expect(plan.ok && plan.columns.mutedReason).toBeNull();
  });

  test("a past expiry is rejected", () => {
    const plan = planPatternMute({
      input: { muted: true, until: new Date("2026-12-01T00:00:00Z") },
      actor,
      now,
    });
    expect(plan.ok).toBe(false);
  });

  test("unmute clears the whole record (reason and expiry are ignored)", () => {
    const plan = planPatternMute({
      input: { muted: false, reason: "ignored", until: new Date("2020-01-01") },
      actor,
      now,
    });
    expect(plan).toEqual({
      ok: true,
      columns: { mutedAt: null, mutedBy: null, mutedReason: null, mutedUntil: null },
      engineMute: null,
    });
  });
});

describe("mapPatternMute", () => {
  const muted = {
    mutedAt: new Date("2026-12-01T00:00:00Z"),
    mutedBy: actor,
    mutedReason: "noise",
    mutedUntil: null,
  };

  test("an unmuted row maps to null", () => {
    expect(
      mapPatternMute({
        row: { mutedAt: null, mutedBy: null, mutedReason: null, mutedUntil: null },
        now,
      }),
    ).toBeNull();
  });

  test("an active mute maps to the DTO", () => {
    expect(mapPatternMute({ row: muted, now })).toEqual({
      mutedAt: muted.mutedAt,
      mutedBy: actor,
      reason: "noise",
      until: null,
    });
  });

  test("an expired mute maps to null (it no longer affects alerting)", () => {
    expect(
      mapPatternMute({
        row: { ...muted, mutedUntil: new Date("2026-12-05T11:00:00Z") },
        now,
      }),
    ).toBeNull();
  });
});
