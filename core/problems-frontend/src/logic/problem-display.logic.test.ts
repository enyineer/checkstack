import { describe, expect, it } from "bun:test";
import {
  flattenEvidence,
  problemDurationMs,
  problemEventLabel,
  problemFlappingLine,
  problemLifecycleLine,
  problemRecoveryLine,
  problemStateLabel,
  problemStateStatus,
} from "./problem-display.logic";

const fmt = (value: Date) => value.toISOString().slice(11, 16);
const at = (iso: string) => new Date(`2026-06-01T${iso}:00Z`);

describe("problem display", () => {
  it("labels and colours states", () => {
    expect(problemStateLabel({ state: "flapping" })).toBe("Flapping");
    expect(problemStateStatus({ state: "open" })).toBe("down");
    expect(problemStateStatus({ state: "recovering" })).toBe("degraded");
    expect(problemStateStatus({ state: "closed" })).toBe("up");
    expect(problemEventLabel({ type: "relapsed" })).toBe("Failed again while recovering");
  });

  it("explains each lifecycle state in one sentence", () => {
    const base = { closeAt: null, flapCount: 0, closedAt: null };
    expect(problemLifecycleLine({ problem: { ...base, state: "open" }, formatTime: fmt })).toBe(
      "It is failing now.",
    );
    expect(
      problemLifecycleLine({
        problem: { ...base, state: "recovering", closeAt: at("10:05") },
        formatTime: fmt,
      }),
    ).toBe("It passed again and closes at 10:05 unless it fails again.");
    expect(
      problemLifecycleLine({
        problem: { ...base, state: "flapping", flapCount: 3, closeAt: at("11:00") },
        formatTime: fmt,
      }),
    ).toBe("It keeps coming back: flapped 3 times. It closes at 11:00 if it stays healthy.");
    expect(
      problemLifecycleLine({
        problem: { ...base, state: "closed", flapCount: 1, closedAt: at("12:00") },
        formatTime: fmt,
      }),
    ).toBe("It closed at 12:00 after flapping once.");
  });

  it("flattens nested evidence into rows", () => {
    expect(
      flattenEvidence({
        evidence: { failing: ["http", "dns"], latency: { p95: 830 }, note: null, empty: [] },
      }),
    ).toEqual([
      { key: "failing", value: "http, dns" },
      { key: "latency.p95", value: "830" },
      { key: "note", value: "-" },
      { key: "empty", value: "none" },
    ]);
    expect(flattenEvidence({ evidence: null })).toEqual([]);
    expect(flattenEvidence({ evidence: { a: 1, b: 2, c: 3 }, maxRows: 2 })).toHaveLength(2);
  });

  it("measures duration until close or now", () => {
    expect(
      problemDurationMs({ problem: { openedAt: at("10:00"), closedAt: at("10:30") }, now: at("12:00") }),
    ).toBe(30 * 60_000);
    expect(problemDurationMs({ problem: { openedAt: at("10:00"), closedAt: null }, now: at("10:10") })).toBe(
      10 * 60_000,
    );
  });

  it("words a recovery time of 0 without a healthy wait", () => {
    const dur = (ms: number) => `${ms / 60_000}m`;
    expect(problemRecoveryLine({ recoveryMs: 0, formatDuration: dur })).toBe(
      "Closes as soon as it is reported fixed",
    );
    expect(problemRecoveryLine({ recoveryMs: 120_000, formatDuration: dur })).toBe(
      "2m healthy before it closes",
    );
  });

  it("does not promise a future close on a closed flapping problem", () => {
    const dur = (ms: number) => `${ms / 60_000}m`;
    const flapped = { flapCount: 1, flapStartedAt: at("04:38") };
    expect(
      problemFlappingLine({
        problem: { ...flapped, state: "closed" },
        stableMs: 45 * 60_000,
        formatTime: fmt,
        formatDuration: dur,
      }),
    ).toBe("Came back 1 time since 04:38.");
    expect(
      problemFlappingLine({
        problem: { ...flapped, flapCount: 4, state: "flapping" },
        stableMs: 30 * 60_000,
        formatTime: fmt,
        formatDuration: dur,
      }),
    ).toBe(
      "Came back 4 times since 04:38. It closes after 30m without failing; nobody is notified about each return.",
    );
  });
});
