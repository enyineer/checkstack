import { describe, expect, it } from "bun:test";
import {
  buildAttemptsQuery,
  buildChannelNameLookup,
  DEFAULT_ATTEMPT_FILTERS,
  emptyStateCopy,
  formatAttemptDuration,
  hasActiveFilters,
} from "./deliveryAttemptsFilter.logic";

const NOW = new Date("2026-03-10T12:00:00Z");

describe("buildAttemptsQuery", () => {
  it("sends only paging with default filters", () => {
    expect(
      buildAttemptsQuery({ filters: DEFAULT_ATTEMPT_FILTERS, page: 0, now: NOW }),
    ).toEqual({ limit: 25, offset: 0 });
  });

  it("maps each filter and page to the server-side input", () => {
    expect(
      buildAttemptsQuery({
        filters: { channel: "notification-slack.slack", status: "failure", range: "7d" },
        page: 2,
        now: NOW,
      }),
    ).toEqual({
      limit: 25,
      offset: 50,
      strategyQualifiedId: "notification-slack.slack",
      status: "failure",
      from: new Date("2026-03-03T12:00:00Z"),
    });
  });

  it("derives the window from the fixed `now`, so paging does not shift it", () => {
    const a = buildAttemptsQuery({ filters: { ...DEFAULT_ATTEMPT_FILTERS, range: "24h" }, page: 0, now: NOW });
    const b = buildAttemptsQuery({ filters: { ...DEFAULT_ATTEMPT_FILTERS, range: "24h" }, page: 3, now: NOW });
    expect(a.from).toEqual(b.from);
  });
});

describe("filter state", () => {
  it("detects active filters", () => {
    expect(hasActiveFilters({ filters: DEFAULT_ATTEMPT_FILTERS })).toBe(false);
    expect(hasActiveFilters({ filters: { ...DEFAULT_ATTEMPT_FILTERS, status: "failure" } })).toBe(true);
  });

  it("explains an empty result differently when filtered", () => {
    expect(emptyStateCopy({ filters: DEFAULT_ATTEMPT_FILTERS }).title).toBe("No delivery attempts yet");
    expect(
      emptyStateCopy({ filters: { ...DEFAULT_ATTEMPT_FILTERS, channel: "x" } }).title,
    ).toBe("No attempts match these filters");
  });
});

describe("buildChannelNameLookup", () => {
  const lookup = buildChannelNameLookup({
    strategies: [
      { qualifiedId: "notification-smtp.smtp", displayName: "Email (SMTP)" },
    ],
  });
  it("maps a qualified id to its display name", () => {
    expect(lookup("notification-smtp.smtp")).toBe("Email (SMTP)");
  });
  it("says Unknown channel, never the raw id, for an unknown strategy", () => {
    expect(lookup("notification-gone.gone")).toBe("Unknown channel");
  });
});

describe("formatAttemptDuration", () => {
  it("shows milliseconds under a second and seconds above", () => {
    expect(formatAttemptDuration({ durationMs: 420 })).toBe("420 ms");
    expect(formatAttemptDuration({ durationMs: 5007 })).toBe("5.0 s");
    expect(formatAttemptDuration({ durationMs: 1500 })).toBe("1.5 s");
  });
});
