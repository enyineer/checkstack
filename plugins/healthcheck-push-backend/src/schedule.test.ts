import { describe, expect, it } from "bun:test";
import {
  cronParseProblem,
  deadlineAfter,
  deadlineAfterMiss,
  expectedGapSeconds,
  describeMiss,
  nextCronOccurrence,
  runDeadline,
  timezoneProblem,
  type ScheduleConfig,
} from "./schedule";

const interval = (overrides: Partial<ScheduleConfig> = {}): ScheduleConfig => ({
  schedule: "interval",
  everyMinutes: 60,
  timezone: "UTC",
  graceSeconds: 300,
  expectStartPing: false,
  maxRunSeconds: 3600,
  ...overrides,
});
const cron = (overrides: Partial<ScheduleConfig> = {}): ScheduleConfig =>
  interval({ schedule: "cron", cron: "0 9 * * *", timezone: "Europe/Berlin", ...overrides });

const at = (iso: string) => new Date(iso);

describe("deadlineAfter (interval)", () => {
  it("is the next call plus the grace period", () => {
    expect(deadlineAfter({ config: interval(), from: at("2025-01-01T10:00:00Z") })).toEqual(
      at("2025-01-01T11:05:00Z"),
    );
  });

  it("with no grace the deadline is exactly the next expected call", () => {
    expect(
      deadlineAfter({ config: interval({ graceSeconds: 0, everyMinutes: 5 }), from: at("2025-01-01T10:00:00Z") }),
    ).toEqual(at("2025-01-01T10:05:00Z"));
  });
});

describe("deadlineAfter (cron + timezone)", () => {
  it("reads the expression in the configured time zone (winter, CET)", () => {
    // 09:00 Europe/Berlin in winter is 08:00Z; grace 5 min.
    expect(deadlineAfter({ config: cron(), from: at("2025-01-15T00:00:00Z") })).toEqual(
      at("2025-01-15T08:05:00Z"),
    );
  });

  it("follows daylight saving time (summer, CEST)", () => {
    // 09:00 Europe/Berlin in summer is 07:00Z.
    expect(deadlineAfter({ config: cron(), from: at("2025-07-15T00:00:00Z") })).toEqual(
      at("2025-07-15T07:05:00Z"),
    );
  });

  it("keeps 09:00 local across the spring-forward day (2025-03-30)", () => {
    // Day before the switch: 09:00 CET = 08:00Z. Day of: 09:00 CEST = 07:00Z.
    const before = deadlineAfter({ config: cron(), from: at("2025-03-29T10:00:00Z") });
    expect(before).toEqual(at("2025-03-30T07:05:00Z"));
    const after = deadlineAfter({ config: cron(), from: at("2025-03-30T08:00:00Z") });
    expect(after).toEqual(at("2025-03-31T07:05:00Z"));
  });

  it("keeps 09:00 local across the fall-back day (2025-10-26)", () => {
    const before = deadlineAfter({ config: cron(), from: at("2025-10-25T10:00:00Z") });
    expect(before).toEqual(at("2025-10-26T08:05:00Z"));
    const after = deadlineAfter({ config: cron(), from: at("2025-10-26T09:00:00Z") });
    expect(after).toEqual(at("2025-10-27T08:05:00Z"));
  });

  it("a time zone that never shifts reads the same all year", () => {
    const config = cron({ timezone: "UTC" });
    expect(deadlineAfter({ config, from: at("2025-03-29T10:00:00Z") })).toEqual(at("2025-03-30T09:05:00Z"));
    expect(deadlineAfter({ config, from: at("2025-07-01T10:00:00Z") })).toEqual(at("2025-07-02T09:05:00Z"));
  });

  it("an hourly cron job inside the skipped spring-forward hour still has a next occurrence", () => {
    const next = nextCronOccurrence({
      expression: "30 * * * *",
      timezone: "Europe/Berlin",
      after: at("2025-03-30T00:45:00Z"),
    });
    expect(next.getTime()).toBeGreaterThan(at("2025-03-30T00:45:00Z").getTime());
    expect(next.getTime() - at("2025-03-30T00:45:00Z").getTime()).toBeLessThanOrEqual(60 * 60_000);
  });
});

describe("runDeadline", () => {
  it("is the start plus the longest run", () => {
    expect(
      runDeadline({ config: interval({ maxRunSeconds: 120 }), startedAt: at("2025-01-01T10:00:00Z") }),
    ).toEqual(at("2025-01-01T10:02:00Z"));
  });
});

describe("deadlineAfterMiss", () => {
  it("interval: steps one window past the missed deadline", () => {
    const next = deadlineAfterMiss({
      config: interval(),
      missedDeadline: at("2025-01-01T11:05:00Z"),
      now: at("2025-01-01T11:05:30Z"),
    });
    expect(next).toEqual(at("2025-01-01T12:05:00Z"));
  });

  it("interval: never backfills after a long outage, the next deadline is in the future", () => {
    const now = at("2025-01-05T00:00:00Z");
    const next = deadlineAfterMiss({
      config: interval(),
      missedDeadline: at("2025-01-01T11:05:00Z"),
      now,
    });
    expect(next.getTime()).toBeGreaterThan(now.getTime());
    expect(next.getTime() - now.getTime()).toBeLessThanOrEqual(60 * 60_000);
    // still on the original 11:05 phase
    expect((next.getTime() - at("2025-01-01T11:05:00Z").getTime()) % (60 * 60_000)).toBe(0);
  });

  it("cron: the next occurrence after the missed one, plus grace", () => {
    const next = deadlineAfterMiss({
      config: cron(),
      missedDeadline: at("2025-01-15T08:05:00Z"),
      now: at("2025-01-15T08:05:30Z"),
    });
    expect(next).toEqual(at("2025-01-16T08:05:00Z"));
  });

  it("cron: never backfills after a long outage", () => {
    const now = at("2025-02-10T12:00:00Z");
    const next = deadlineAfterMiss({
      config: cron(),
      missedDeadline: at("2025-01-15T08:05:00Z"),
      now,
    });
    expect(next).toEqual(at("2025-02-11T08:05:00Z"));
  });
});

describe("validation", () => {
  it("accepts a five-field cron and rejects the rest", () => {
    expect(cronParseProblem({ expression: "0 2 * * *" })).toBeUndefined();
    expect(cronParseProblem({ expression: "*/5 * * * *" })).toBeUndefined();
    expect(cronParseProblem({ expression: "0 0 2 * * *" })).toContain("five fields");
    expect(cronParseProblem({ expression: "nonsense" })).toContain("five fields");
    expect(cronParseProblem({ expression: "61 * * * *" })).toContain("Not a valid cron");
  });

  it("knows real IANA zones only", () => {
    expect(timezoneProblem({ timezone: "Europe/Berlin" })).toBeUndefined();
    expect(timezoneProblem({ timezone: "UTC" })).toBeUndefined();
    expect(timezoneProblem({ timezone: "Mars/Olympus" })).toContain("Unknown time zone");
  });
});

describe("describeMiss", () => {
  it("names the schedule that was missed", () => {
    expect(
      describeMiss({ config: interval(), deadline: at("2025-01-01T11:05:00Z"), startedAt: null }),
    ).toContain("Expected every 1 hour");
    expect(
      describeMiss({ config: cron(), deadline: at("2025-01-15T08:05:00Z"), startedAt: null }),
    ).toContain('"0 9 * * *" (Europe/Berlin)');
  });

  it("names a run that started and never finished", () => {
    expect(
      describeMiss({
        config: interval({ maxRunSeconds: 600 }),
        deadline: at("2025-01-01T11:05:00Z"),
        startedAt: at("2025-01-01T10:00:00Z"),
      }),
    ).toContain("did not finish within 10 minutes");
  });
});

describe("expectedGapSeconds", () => {
  it("is the interval for an interval schedule", () => {
    expect(expectedGapSeconds({ config: interval({ everyMinutes: 5 }) })).toBe(300);
  });
  it("is the distance between occurrences for a cron schedule", () => {
    expect(
      expectedGapSeconds({ config: cron({ cron: "0 9 * * *" }), from: at("2025-01-01T00:00:00Z") }),
    ).toBe(86_400);
    expect(
      expectedGapSeconds({ config: cron({ cron: "*/15 * * * *" }), from: at("2025-01-01T00:00:00Z") }),
    ).toBe(900);
  });
});
