import { describe, expect, it } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  queueAccess,
  queueLagAlertType,
  queueLagProblem,
  type LagSeverity,
} from "@checkstack/queue-common";
import { normalizeStory } from "@checkstack/problems-common";
import { resolveStoredText } from "@checkstack/common";
import {
  buildQueueLagProblemDispatch,
  buildQueueLagStory,
  calculateLagSeverity,
  createQueueLagChecker,
} from "./problems";

const MIN = 60_000;
const thresholds = { warningThreshold: 100, criticalThreshold: 500 };

function harness() {
  const sent: Array<ReturnType<typeof buildQueueLagProblemDispatch>> = [];
  const broadcasts: Array<{ pending: number; severity: LagSeverity }> = [];
  const sim = createInMemoryProblems({ kind: queueLagProblem, notify: async (context) => void sent.push(buildQueueLagProblemDispatch({ context })), defaultFollowerUserIds: ["admin-1"] });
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

describe("Queue lag story", () => {
  const warning = { pending: 150, thresholds, severity: "warning" as const };

  it("tells the real subject in plain words, with facts and units", () => {
    const story = normalizeStory({ story: buildQueueLagStory(warning) });
    expect(resolveStoredText(story.headline)).toBe(
      "Jobs are piling up in the job queue (150 waiting), so background work runs late",
    );
    const group = story.findings[0]!;
    expect(resolveStoredText(group.symptom)).toBe("Too many jobs waiting");
    const item = group.items[0]!;
    expect(resolveStoredText(item.label)).toBe("Job queue");
    expect(item.state).toBe("failing");
    expect(item.facts.map((f) => [resolveStoredText(f.field), f.value, f.expected])).toEqual([
      ["Jobs waiting", "150 jobs", "under 100 jobs"],
      ["Warning level", "100 jobs", undefined],
      ["Critical level", "500 jobs", undefined],
    ]);
  });

  it("escalates the headline at critical and marks the item ok once caught up", () => {
    const critical = buildQueueLagStory({ pending: 600, thresholds, severity: "critical" });
    expect(resolveStoredText(critical.headline)).toBe("The job queue is badly behind (600 waiting)");
    const clear = buildQueueLagStory({ pending: 3, thresholds, severity: "none" });
    expect(clear.findings[0]!.items[0]!.state).toBe("ok");
  });

  it("keeps the same group and item ids on every report", () => {
    const a = buildQueueLagStory(warning);
    const b = buildQueueLagStory({ pending: 700, thresholds, severity: "critical" });
    expect(a.findings.map((g) => [g.id, g.items.map((i) => i.id)])).toEqual(
      b.findings.map((g) => [g.id, g.items.map((i) => i.id)]),
    );
  });

  it("links the subject and a primary next step to the queue settings", () => {
    const links = buildQueueLagStory(warning).links;
    expect(links.map((l) => [l.namespace, l.role])).toEqual([
      ["queue", "subject"],
      ["queue", "primary"],
    ]);
    expect(resolveStoredText(links[1]!.label)).toBe("Open queue settings");
  });

  it("sends a story on every report, the open and the clear path", async () => {
    const sim = createInMemoryProblems({ kind: queueLagProblem });
    const stories: Array<{ condition: string; headline: string | undefined }> = [];
    let pending = 150;
    const check = createQueueLagChecker({
      handle: {
        findActive: sim.handle.findActive,
        report: async (input) => {
          stories.push({
            condition: input.condition,
            headline: input.story ? resolveStoredText(input.story.headline) : undefined,
          });
          return sim.handle.report(input);
        },
      },
      getPending: async () => pending,
      getThresholds: async () => thresholds,
    });
    await check();
    pending = 10;
    await check();
    expect(stories).toEqual([
      { condition: "bad", headline: "Jobs are piling up in the job queue (150 waiting), so background work runs late" },
      { condition: "clear", headline: "The job queue has caught up (10 waiting)" },
    ]);
  });
});
