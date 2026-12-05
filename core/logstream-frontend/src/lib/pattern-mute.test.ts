import { describe, expect, test } from "bun:test";
import {
  describeMuteOutcome,
  describePatternMute,
  resolveMuteUntil,
} from "./pattern-mute";

const NOW = new Date("2026-12-05T12:00:00Z");
const fmt = (d: Date) => d.toISOString();

describe("resolveMuteUntil", () => {
  test("indefinite has no expiry", () => {
    expect(resolveMuteUntil({ duration: "indefinite", now: NOW })).toBeUndefined();
  });

  test("a duration resolves to now + its length", () => {
    expect(resolveMuteUntil({ duration: "7d", now: NOW })).toEqual(
      new Date("2026-12-12T12:00:00Z"),
    );
    expect(resolveMuteUntil({ duration: "1h", now: NOW })).toEqual(
      new Date("2026-12-05T13:00:00Z"),
    );
  });
});

describe("describePatternMute", () => {
  const base = {
    mutedAt: NOW,
    mutedBy: { type: "user" as const, id: "u1", name: "Ada" },
    reason: null,
    until: null,
  };

  test("indefinite mute without reason", () => {
    expect(describePatternMute({ mute: base, formatDate: fmt })).toBe(
      "Muted by Ada on 2026-12-05T12:00:00.000Z until someone unmutes it.",
    );
  });

  test("expiring mute with reason, falling back to the actor id", () => {
    expect(
      describePatternMute({
        mute: {
          ...base,
          mutedBy: { type: "application", id: "app-1" },
          reason: "noisy retry",
          until: new Date("2026-12-12T12:00:00Z"),
        },
        formatDate: fmt,
      }),
    ).toBe(
      "Muted by app-1 on 2026-12-05T12:00:00.000Z until 2026-12-12T12:00:00.000Z. Reason: noisy retry",
    );
  });
});

describe("describeMuteOutcome", () => {
  test("no referencing checks is a plain success", () => {
    expect(describeMuteOutcome({ referencingChecks: [] }).warning).toBe(false);
  });

  test("referencing checks produce a warning naming them", () => {
    const outcome = describeMuteOutcome({ referencingChecks: ["Retry watcher"] });
    expect(outcome.warning).toBe(true);
    expect(outcome.message).toContain("Retry watcher");
    expect(outcome.message).toContain("keep alerting");
  });
});
