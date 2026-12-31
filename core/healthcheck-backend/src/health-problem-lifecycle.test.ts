import { describe, expect, it } from "bun:test";
import type { ProblemMessage } from "@checkstack/problems-common";
import {
  applyReport,
  applyTimer,
  type LifecycleDecision,
  type ProblemRecord,
} from "@checkstack/problems-backend/testing";
import {
  DEFAULT_STATE_THRESHOLDS,
  healthCheckProblem,
  healthCheckRecoveryMs,
  healthProblemSeverity,
  type HealthCheckStatus,
  type SystemHealthStatus,
} from "@checkstack/healthcheck-common";
import { evaluateHealthStatus } from "./state-evaluator";
import { planHealthProblemReport } from "./problem-reporter";

/**
 * End-to-end guard for the notification volume of a flapping check: runs go
 * through the REAL threshold evaluator, the REAL report rule of the executor
 * and the REAL problem lifecycle (an in-memory store applying it exactly like
 * the Postgres store does). Only the transport is simulated.
 */

const MIN = 60_000;
const T0 = new Date("2026-01-01T00:00:00Z").getTime();

function simulateCheck({
  intervalSeconds,
  recoverySeconds = null,
}: {
  intervalSeconds: number;
  recoverySeconds?: number | null;
}) {
  const rows: ProblemRecord[] = [];
  const sent: Array<{ at: number; message: ProblemMessage }> = [];
  const runs: Array<{ status: HealthCheckStatus; timestamp: Date }> = [];
  let previous: SystemHealthStatus | undefined;
  let nextId = 1;
  const recoveryMs = healthCheckRecoveryMs({ recoverySeconds, intervalSeconds });
  const kind = {
    clear: healthCheckProblem.recovery.clear,
    notifyOnDeescalate: healthCheckProblem.notifyOnDeescalate,
  };

  const current = () => rows.find((r) => r.state !== "closed") ?? null;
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
    for (const m of decision.messages) sent.push({ at, message: m.message });
  };
  const fireTimers = (until: number) => {
    for (;;) {
      const open = current();
      if (!open?.closeAt || open.closeAt.getTime() > until) return;
      apply(applyTimer({ current: open, now: new Date(until) }), open.closeAt.getTime());
    }
  };

  const run = (at: number, status: HealthCheckStatus) => {
    fireTimers(at);
    runs.unshift({ status, timestamp: new Date(at) });
    const checkStatus = evaluateHealthStatus({
      runs: runs.slice(0, 50),
      thresholds: DEFAULT_STATE_THRESHOLDS,
    });
    const plan = planHealthProblemReport({ previous, next: checkStatus });
    previous = checkStatus;
    if (plan === "clear-if-active" && !current()) return;
    apply(
      applyReport({
        current: current(),
        latest: rows.at(-1) ?? null,
        report: {
          condition: plan === "bad" ? "bad" : "clear",
          severity: checkStatus === "healthy" ? "info" : healthProblemSeverity({ status: checkStatus }),
          title: "API failing on Payments",
          summary: null,
          evidence: { at },
          observedAt: new Date(at),
          recoveryMs,
          flapLookbackMs: undefined,
        },
        kind,
        mutedNow: null,
      }),
      at,
    );
  };

  return { run, fireTimers, rows, messages: () => sent.map((s) => s.message) };
}

describe("health-check problems: notifications of a flapping check", () => {
  it("failing for 2 runs every 20 min over 4 h: 4 messages in all (opened, recovered, flapping, then one recovered after the stable window)", () => {
    // 60 s interval, Automatic recovery = 2 min; default thresholds open the
    // problem on the 2nd failing run (degraded).
    const sim = simulateCheck({ intervalSeconds: 60 });
    const end = T0 + 4 * 60 * MIN;
    for (let at = T0; at < end; at += MIN) {
      const minuteOfCycle = ((at - T0) / MIN) % 20;
      sim.run(at, minuteOfCycle < 2 ? "unhealthy" : "healthy");
    }
    sim.fireTimers(end);
    expect(sim.messages()).toEqual(["opened", "recovered", "flapping"]);

    // Stable: one recovered message with the flap summary, one problem.
    for (let at = end; at < end + 60 * MIN; at += MIN) sim.run(at, "healthy");
    sim.fireTimers(end + 60 * MIN);
    expect(sim.messages()).toEqual(["opened", "recovered", "flapping", "recovered"]);
    expect(sim.rows).toHaveLength(1);
    expect(sim.rows[0]!.state).toBe("closed");
    expect(sim.rows[0]!.flapCount).toBe(11);
  });

  it("failing every minute never leaves recovering: opened, then recovered", () => {
    // 15 s interval, fail 2 / pass 2: the healthy gap (30 s) is far below the
    // Automatic recovery time (2 min), so the problem never closes while it flaps.
    const sim = simulateCheck({ intervalSeconds: 15 });
    const end = T0 + 60 * MIN;
    let tick = 0;
    for (let at = T0; at < end; at += 15_000, tick++) {
      sim.run(at, tick % 4 < 2 ? "unhealthy" : "healthy");
    }
    expect(sim.messages()).toEqual(["opened"]);
    for (let at = end; at < end + 10 * MIN; at += 15_000) sim.run(at, "healthy");
    sim.fireTimers(end + 10 * MIN);
    expect(sim.messages()).toEqual(["opened", "recovered"]);
    expect(sim.rows[0]!.flapCount).toBe(0);
  });

  it("a longer custom recovery time absorbs the 20-minute flap entirely", () => {
    const sim = simulateCheck({ intervalSeconds: 60, recoverySeconds: 30 * 60 });
    const end = T0 + 4 * 60 * MIN;
    for (let at = T0; at < end; at += MIN) {
      const minuteOfCycle = ((at - T0) / MIN) % 20;
      sim.run(at, minuteOfCycle < 2 ? "unhealthy" : "healthy");
    }
    for (let at = end; at < end + 3 * 60 * MIN; at += MIN) sim.run(at, "healthy");
    sim.fireTimers(end + 3 * 60 * MIN);
    expect(sim.messages()).toEqual(["opened", "recovered"]);
  });

  it("the recovery time decides when the problem closes", () => {
    const closeAfter = (recoverySeconds: number | null) => {
      const sim = simulateCheck({ intervalSeconds: 60, recoverySeconds });
      sim.run(T0, "unhealthy");
      sim.run(T0 + MIN, "unhealthy");
      for (let at = T0 + 2 * MIN; at < T0 + 120 * MIN; at += MIN) sim.run(at, "healthy");
      return sim.rows[0]!.closedAt!.getTime() - (T0 + 2 * MIN);
    };
    expect(closeAfter(null)).toBe(2 * MIN);
    expect(closeAfter(600)).toBe(10 * MIN);
    expect(closeAfter(3600)).toBe(60 * MIN);
  });
});
