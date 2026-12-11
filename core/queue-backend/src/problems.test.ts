import { describe, expect, it } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/src/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  queueAccess,
  queueLagAlertType,
  queueLagProblem,
  type LagSeverity,
} from "@checkstack/queue-common";
import {
  buildQueueLagProblemDispatch,
  calculateLagSeverity,
  createQueueLagChecker,
} from "./problems";

const MIN = 60_000;
const thresholds = { warningThreshold: 100, criticalThreshold: 500 };

function harness() {
  const sent: Array<ReturnType<typeof buildQueueLagProblemDispatch>> = [];
  const broadcasts: Array<{ pending: number; severity: LagSeverity }> = [];
  const sim = createInMemoryProblems(
    queueLagProblem,
    { notify: async (context) => void sent.push(buildQueueLagProblemDispatch({ context })) },
    { defaultFollowerUserIds: ["admin-1"] },
  );
  let pending = 0;
  const check = createQueueLagChecker({
    handle: sim.handle,
    getPending: async () => pending,
    getThresholds: async () => thresholds,
    broadcast: async (payload) => void broadcasts.push(payload),
    now: () => sim.date(),
  });
  return {
    sim,
    sent,
    broadcasts,
    checkAt: async (value: number) => {
      pending = value;
      return check();
    },
  };
}

describe("calculateLagSeverity", () => {
  it("maps the pending count onto the thresholds", () => {
    expect(calculateLagSeverity({ pending: 99, thresholds })).toBe("none");
    expect(calculateLagSeverity({ pending: 100, thresholds })).toBe("warning");
    expect(calculateLagSeverity({ pending: 500, thresholds })).toBe("critical");
  });
});

describe("Queue lag problem", () => {
  it("opens at the warning threshold and notifies queue readers without a follow", async () => {
    const { sim, sent, broadcasts, checkAt } = harness();
    await checkAt(50);
    expect(sim.problems()).toHaveLength(0);
    expect(broadcasts).toHaveLength(0);
    await checkAt(150);
    expect(sim.problems()[0]!.state).toBe("open");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.alertTypeId).toBe(queueLagAlertType.alertTypeId);
    expect(sent[0]!.title).toBe("Queue lag: 150 jobs waiting");
    expect(sent[0]!.importance).toBe("warning");
    expect(sent[0]!.defaultFollowerUserIds).toEqual(["admin-1"]);
    expect(sent[0]!.idempotencyKey).toMatch(/^problem:/);
    expect(broadcasts).toEqual([{ pending: 150, severity: "warning" }]);
  });

  it("escalates to critical once, and broadcasts only severity changes", async () => {
    const { sent, broadcasts, checkAt } = harness();
    await checkAt(150);
    await checkAt(160);
    await checkAt(600);
    await checkAt(700);
    expect(sent.map((s) => s.title)).toEqual([
      "Queue lag: 150 jobs waiting",
      "Queue lag critical: 600 jobs waiting",
    ]);
    expect(sent[1]!.importance).toBe("critical");
    expect(broadcasts.map((b) => b.severity)).toEqual(["warning", "critical"]);
  });

  it("recovers after 5 minutes below the warning threshold", async () => {
    const { sim, sent, broadcasts, checkAt } = harness();
    await checkAt(150);
    await sim.advance(MIN);
    await checkAt(10);
    expect(sim.problems()[0]!.state).toBe("recovering");
    expect(broadcasts.at(-1)).toEqual({ pending: 10, severity: "none" });
    await sim.advance(5 * MIN);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual(["Queue lag: 150 jobs waiting", "Queue caught up"]);
  });

  it("is readable only with the global queue read rule", () => {
    const key = { scope: "platform" } as const;
    const kind = queueLagProblem;
    expect(
      canReadProblemOfKind({ kind, key, facts: staticGateFacts({ rules: [queueAccess.settings.read] }) }),
    ).toBe(true);
    expect(canReadProblemOfKind({ kind, key, facts: staticGateFacts({}) })).toBe(false);
    expect(canReadProblemOfKind({ kind, key, facts: staticGateFacts({ isService: true }) })).toBe(true);
    expect(kind.defaultFollowers).toBe("gate-rule-holders");
  });
});
