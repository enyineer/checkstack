import { describe, expect, it } from "bun:test";
import type { ProblemMessage, ProblemSeverity } from "@checkstack/problems-common";
import {
  applyClose,
  applyReport,
  applyTimer,
  applyUnmute,
  type LifecycleDecision,
  type MuteRef,
  type ProblemRecord,
} from "./lifecycle";

const MIN = 60_000;
const T0 = new Date("2026-01-01T00:00:00Z").getTime();

/**
 * An in-memory problem store driving the pure lifecycle exactly like the
 * Postgres store does: timers fire at `closeAt`, reports apply in order.
 */
function createSim({
  clear = "edge",
  recoveryMs = 2 * MIN,
}: { clear?: "edge" | "quiet"; recoveryMs?: number } = {}) {
  const rows: ProblemRecord[] = [];
  const notes: string[] = [];
  const sent: Array<{ at: number; message: ProblemMessage; problemId: string }> = [];
  let nextId = 1;
  let mute: MuteRef | null = null;

  const apply = (decision: LifecycleDecision, at: number) => {
    if (decision.action === "ignore") return;
    let record: ProblemRecord;
    if (decision.action === "create") {
      record = { id: `p${nextId++}`, ...decision.record };
      rows.push(record);
    } else {
      record = decision.record;
      rows[rows.findIndex((r) => r.id === record.id)] = record;
    }
    for (const event of decision.events) if (event.note) notes.push(event.note);
    for (const m of decision.messages) sent.push({ at, message: m.message, problemId: record.id });
  };
  const current = () => rows.find((r) => r.state !== "closed") ?? null;
  const latest = () => rows.at(-1) ?? null;

  const fireTimers = (until: number) => {
    for (;;) {
      const open = current();
      if (!open?.closeAt || open.closeAt.getTime() > until) return;
      apply(applyTimer({ current: open, now: new Date(until) }), open.closeAt.getTime());
    }
  };

  const report = (at: number, condition: "bad" | "clear", severity: ProblemSeverity = "error") => {
    fireTimers(at);
    apply(
      applyReport({
        current: current(),
        latest: latest(),
        report: {
          condition,
          severity,
          title: "API failing",
          summary: null,
          evidence: { at },
          observedAt: new Date(at),
          recoveryMs,
          flapLookbackMs: undefined,
        },
        kind: { clear, notifyOnDeescalate: false },
        mutedNow: condition === "bad" ? mute : null,
      }),
      at,
    );
  };

  return {
    rows,
    notes,
    sent,
    report,
    fireTimers,
    setMute: (m: MuteRef | null) => {
      mute = m;
    },
    unmute: (at: number) => {
      const open = current();
      if (open) apply(applyUnmute({ current: open, now: new Date(at), stillMuted: mute }), at);
    },
    close: (at: number, reason: string) => {
      const open = current();
      if (open) apply(applyClose({ current: open, now: new Date(at), reason }), at);
    },
    messages: () => sent.map((s) => s.message),
  };
}

describe("lifecycle: closing a problem nothing watches anymore", () => {
  it("closes at once, says why, and tells whoever heard it open", () => {
    const sim = createSim();
    sim.report(T0, "bad");
    sim.close(T0 + MIN, "No longer checked: the health check is paused");
    expect(sim.rows[0]).toMatchObject({ state: "closed", closedAt: new Date(T0 + MIN), closeAt: null });
    expect(sim.notes.at(-1)).toBe("No longer checked: the health check is paused");
    expect(sim.messages()).toEqual(["opened", "recovered"]);
  });

  it("stays silent when the opening was silenced", () => {
    const sim = createSim();
    sim.setMute({ kind: "maintenance", id: "m1" });
    sim.report(T0, "bad");
    sim.close(T0 + MIN, "Paused");
    expect(sim.rows[0]?.state).toBe("closed");
    expect(sim.messages()).toEqual([]);
  });

  for (const clear of ["edge", "quiet"] as const) {
    it(`opens a new problem when the trouble shows up again soon after (${clear})`, () => {
      const sim = createSim({ clear });
      sim.report(T0, "bad");
      sim.close(T0 + MIN, "Paused");
      sim.report(T0 + MIN, "bad");
      expect(sim.rows.map((row) => [row.state, row.occurrence, row.flapCount])).toEqual([
        ["closed", 1, 0],
        ["open", 2, 0],
      ]);
      expect(sim.messages()).toEqual(["opened", "recovered", "opened"]);
      expect(sim.notes.join(" ")).not.toContain("after it recovered");
    });
  }

  it("does not count as a return while it was recovering or going on and off", () => {
    const sim = createSim();
    sim.report(T0, "bad");
    sim.report(T0 + MIN, "clear");
    sim.fireTimers(T0 + 4 * MIN);
    sim.report(T0 + 5 * MIN, "bad");
    sim.report(T0 + 6 * MIN, "clear");
    expect(sim.rows[0]?.state).toBe("flapping");
    sim.close(T0 + 7 * MIN, "Paused");
    sim.report(T0 + 8 * MIN, "bad");
    expect(sim.rows.map((row) => row.state)).toEqual(["closed", "open"]);
  });

  it("the new problem goes on and off like any other after a real recovery", () => {
    const sim = createSim();
    sim.report(T0, "bad");
    sim.close(T0 + MIN, "Paused");
    sim.report(T0 + 2 * MIN, "bad");
    sim.report(T0 + 3 * MIN, "clear");
    sim.report(T0 + 10 * MIN, "bad");
    expect(sim.rows.map((row) => row.state)).toEqual(["closed", "flapping"]);
  });

  it("ignores a failure that was observed before the close", () => {
    const sim = createSim();
    sim.report(T0, "bad");
    sim.close(T0 + 2 * MIN, "Paused");
    sim.report(T0 + MIN, "bad");
    expect(sim.rows.map((row) => row.state)).toEqual(["closed"]);
  });
});

describe("timeline notes", () => {
  it("use words that fit every kind of problem, not those of a health check", () => {
    const sim = createSim({ recoveryMs: 2 * MIN });
    for (const start of [0, 10, 25]) {
      sim.report(T0 + start * MIN, "bad", "warning");
      sim.report(T0 + (start + 1) * MIN, "clear", "warning");
      sim.report(T0 + (start + 2) * MIN, "bad", "critical");
      sim.report(T0 + (start + 3) * MIN, "clear", "critical");
    }
    sim.fireTimers(T0 + 5 * 60 * MIN);
    expect(sim.notes.length).toBeGreaterThan(5);
    expect(sim.notes).toContain("From warning to critical");
    // The opening note is the title, which belongs to the kind.
    expect(sim.notes.filter((note) => note !== "API failing").join(" | ")).not.toMatch(/\b(fail\w*|pass\w*|healthy|flapp\w*)\b|->/i);
  });
});

describe("lifecycle: flapping guard (resolution-3 section 1)", () => {
  it("a check failing 2 min every 20 min for 4 h sends 4 messages in all: opened, recovered, flapping, then one recovered with a summary after the stable window", () => {
    const sim = createSim({ recoveryMs: 2 * MIN });
    for (let cycle = 0; cycle < 12; cycle++) {
      const start = T0 + cycle * 20 * MIN;
      sim.report(start, "bad");
      sim.report(start + MIN, "bad");
      sim.report(start + 2 * MIN, "clear");
    }
    const end = T0 + 4 * 60 * MIN;
    sim.fireTimers(end - 1);
    // While it flaps: opened, recovered (first close: nobody knew yet), flapping.
    expect(sim.messages()).toEqual(["opened", "recovered", "flapping"]);

    // Stable for S (30 min) after the last failure: one recovered, with the summary.
    sim.fireTimers(end + 60 * MIN);
    expect(sim.messages()).toEqual(["opened", "recovered", "flapping", "recovered"]);
    expect(sim.rows).toHaveLength(1);
    const problem = sim.rows[0]!;
    expect(problem.state).toBe("closed");
    expect(problem.flapCount).toBe(11);
  });

  it("a check flapping every minute never leaves recovering: opened, then recovered", () => {
    const sim = createSim({ recoveryMs: 2 * MIN });
    for (let i = 0; i < 60; i++) {
      sim.report(T0 + i * MIN, "bad");
      sim.report(T0 + i * MIN + 30_000, "clear");
    }
    sim.fireTimers(T0 + 3 * 60 * MIN);
    expect(sim.messages()).toEqual(["opened", "recovered"]);
    expect(sim.rows[0]!.flapCount).toBe(0);
  });

  it("outside the flap lookback a recurrence is a new problem (2nd occurrence)", () => {
    const sim = createSim({ recoveryMs: 2 * MIN });
    sim.report(T0, "bad");
    sim.report(T0 + MIN, "clear");
    sim.report(T0 + 2 * 60 * MIN, "bad");
    expect(sim.rows.map((r) => r.occurrence)).toEqual([1, 2]);
    expect(sim.messages()).toEqual(["opened", "recovered", "opened"]);
  });

  it("closes a flapping problem only after the stable time S, not R", () => {
    const sim = createSim({ recoveryMs: 2 * MIN });
    sim.report(T0, "bad");
    sim.report(T0 + MIN, "clear");
    sim.report(T0 + 10 * MIN, "bad"); // reopened as flapping
    sim.report(T0 + 11 * MIN, "clear");
    sim.fireTimers(T0 + 11 * MIN + 29 * MIN);
    expect(sim.rows[0]!.state).toBe("flapping");
    sim.fireTimers(T0 + 11 * MIN + 30 * MIN);
    expect(sim.rows[0]!.state).toBe("closed");
  });
});

describe("lifecycle: recovery time and ordering", () => {
  it("failing again inside R continues silently", () => {
    const sim = createSim({ recoveryMs: 5 * MIN });
    sim.report(T0, "bad");
    sim.report(T0 + MIN, "clear");
    sim.report(T0 + 3 * MIN, "bad");
    expect(sim.rows[0]!.state).toBe("open");
    expect(sim.messages()).toEqual(["opened"]);
  });

  it("ignores a report older than the last applied one (last writer by observedAt)", () => {
    const sim = createSim();
    sim.report(T0 + MIN, "bad");
    sim.report(T0, "clear");
    expect(sim.rows[0]!.state).toBe("open");
  });

  it("R = 0 closes on the first clear", () => {
    const sim = createSim({ recoveryMs: 0 });
    sim.report(T0, "bad");
    sim.report(T0 + 1000, "clear");
    expect(sim.rows[0]!.state).toBe("closed");
    expect(sim.messages()).toEqual(["opened", "recovered"]);
  });

  it("quiet kinds close after R without a bad report", () => {
    const sim = createSim({ clear: "quiet", recoveryMs: 15 * MIN });
    sim.report(T0, "bad");
    sim.report(T0 + 10 * MIN, "bad");
    sim.fireTimers(T0 + 24 * MIN);
    expect(sim.rows[0]!.state).toBe("open");
    sim.fireTimers(T0 + 25 * MIN);
    expect(sim.rows[0]!.state).toBe("closed");
  });

  it("escalation notifies, also while flapping; de-escalation does not by default", () => {
    const sim = createSim();
    sim.report(T0, "bad", "warning");
    sim.report(T0 + MIN, "bad", "critical");
    sim.report(T0 + 2 * MIN, "bad", "warning");
    expect(sim.messages()).toEqual(["opened", "escalated"]);
  });
});

describe("lifecycle: mutes (you hear the end of what you heard the start of)", () => {
  const maintenance = { kind: "maintenance", id: "m1" };

  it("(a) flapping during a suppression sends nothing", () => {
    const sim = createSim();
    sim.setMute(maintenance);
    for (let cycle = 0; cycle < 6; cycle++) {
      sim.report(T0 + cycle * 20 * MIN, "bad");
      sim.report(T0 + cycle * 20 * MIN + 2 * MIN, "clear");
    }
    sim.fireTimers(T0 + 5 * 60 * MIN);
    expect(sim.messages()).toEqual([]);
  });

  it("(b) a problem notified before the mute sends exactly one recovered", () => {
    const sim = createSim();
    sim.report(T0, "bad", "warning");
    sim.setMute(maintenance);
    sim.report(T0 + MIN, "bad", "critical"); // escalation while muted: silent
    sim.report(T0 + 2 * MIN, "clear");
    sim.fireTimers(T0 + 10 * MIN);
    expect(sim.messages()).toEqual(["opened", "recovered"]);
  });

  it("(c) a muted problem still open when the mute ends sends exactly one still-open", () => {
    const sim = createSim();
    sim.setMute(maintenance);
    sim.report(T0, "bad");
    sim.setMute(null);
    sim.unmute(T0 + 30 * MIN);
    sim.unmute(T0 + 31 * MIN);
    expect(sim.messages()).toEqual(["still-open"]);
    // ...and from then on people hear the end too.
    sim.report(T0 + 40 * MIN, "clear");
    sim.fireTimers(T0 + 50 * MIN);
    expect(sim.messages()).toEqual(["still-open", "recovered"]);
  });

  it("(d) a problem that got worse during the mute says so once when the mute ends", () => {
    const sim = createSim();
    sim.report(T0, "bad", "warning");
    sim.setMute(maintenance);
    sim.report(T0 + MIN, "bad", "critical");
    sim.report(T0 + 2 * MIN, "bad", "critical");
    expect(sim.messages()).toEqual(["opened"]);
    sim.setMute(null);
    sim.unmute(T0 + 30 * MIN);
    sim.unmute(T0 + 31 * MIN);
    expect(sim.messages()).toEqual(["opened", "escalated"]);
    expect(sim.rows[0]).toMatchObject({ mutedBy: null, announcedSeverity: null });
  });

  it("(e) a problem that got worse and better again during the mute says nothing", () => {
    const sim = createSim();
    sim.report(T0, "bad", "warning");
    sim.setMute(maintenance);
    sim.report(T0 + MIN, "bad", "critical");
    sim.report(T0 + 2 * MIN, "bad", "warning");
    sim.setMute(null);
    sim.unmute(T0 + 30 * MIN);
    expect(sim.messages()).toEqual(["opened"]);
  });

  it("a muted problem that closed during the mute sends nothing at all", () => {
    const sim = createSim();
    sim.setMute(maintenance);
    sim.report(T0, "bad");
    sim.report(T0 + MIN, "clear");
    sim.fireTimers(T0 + 10 * MIN);
    sim.setMute(null);
    sim.unmute(T0 + 20 * MIN);
    expect(sim.messages()).toEqual([]);
  });
});

describe("a source whose clock ran ahead", () => {
  it("does not make correct reports look old", () => {
    const ahead = new Date(T0 + 30 * MIN);
    const now = new Date(T0 + MIN);
    const report = (observedAt: Date) => ({
      condition: "clear" as const,
      title: "API failing",
      summary: null,
      evidence: {},
      observedAt,
      recoveryMs: 2 * MIN,
      flapLookbackMs: undefined,
    });
    const kind = { clear: "edge", notifyOnDeescalate: false } as const;
    const opened = applyReport({
      current: null,
      latest: null,
      report: { ...report(ahead), condition: "bad", severity: "error" },
      kind,
      mutedNow: null,
    });
    if (opened.action !== "create") throw new Error("expected a new problem");
    const current: ProblemRecord = { id: "p", ...opened.record };
    const decision = applyReport({ current, latest: current, report: report(now), kind, mutedNow: null, now });
    expect(decision).toMatchObject({ action: "update", record: { state: "recovering", observedAt: now } });
  });
});
