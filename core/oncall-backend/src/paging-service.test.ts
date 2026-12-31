import { VOICE_STRATEGY_QUALIFIED_ID } from "@checkstack/voice-backend-api";
import { describe, expect, test } from "bun:test";
import {
  pageNotificationKey,
  type PagingChain,
} from "@checkstack/oncall-common";
import { CALL_NOT_NEEDED } from "@checkstack/voice-backend-api";
import {
  IN_APP_DELIVERY_ID,
  NO_CHANNEL_DELIVERY_ID,
} from "@checkstack/notification-common";
import { FakePageStore } from "./page-store-fake";
import {
  coversOccurrence,
  HANDOFF_MAX_ATTEMPTS,
  PagingService,
  StepStillSendingError,
  type PageDelivery,
  type PagingDeps,
  type ResolvedOnCall,
  STARTED_EARLY_NOTE,
} from "./paging-service";

interface QueuedStep {
  pageId: string;
  kind: "notify" | "timeout";
  level: number;
  cycle: number;
  dueAt: number;
}

/** A page engine over fakes with a controllable clock and an in-memory queue. */
function harness({
  chain,
  policyId = "pol",
  problemId = null as string | null,
  handoff,
  alertFilter = null,
}: {
  chain: PagingChain;
  alertFilter?: ResolvedOnCall["alertFilter"];
  policyId?: string | null;
  problemId?: string | null;
  handoff?: PagingDeps["handoff"];
}) {
  const store = new FakePageStore();
  let clock = Date.parse("2026-03-01T10:00:00Z");
  const queue = new Map<string, QueuedStep>();
  const handoffs = new Map<string, { pageId: string; dueAt: number }>();
  const notifications: Array<Parameters<PagingDeps["notifyUsers"]>[0]> = [];
  const sentKeys = new Set<string>();
  const emitted: Array<{ id: string; payload: unknown }> = [];
  const responders: Array<{
    problemId: string;
    userId: string | null;
    onlyIfUnset: boolean;
  }> = [];
  const homeAcks: Array<{ userId: string; systemId: string }> = [];
  const state = {
    chain,
    alertFilter,
    failNotify: false,
    failTeam: false,
    scheduleTimeZone: null as string | null,
    namesDown: false,
    deliveries: {} as Record<string, PageDelivery[]>,
    emitDown: false,
    problemOpen: true,
    operators: new Set(["alice", "bob"]),
    removedUsers: new Set<string>(),
  };

  const resolveOnCall = async (): Promise<ResolvedOnCall> => ({
    attached: true,
    policyId,
    scheduleId: "sch",
    unknownReason: null,
    alertFilter: state.alertFilter,
    scheduleUserIds: ["carol"],
    chain: {
      repeatCount: state.chain.repeatCount,
      levels: state.chain.levels.map((l) => ({
        ...l,
        userIds: l.userIds.filter((u) => !state.removedUsers.has(u)),
      })),
    },
  });

  const service = new PagingService({
    store: store as never,
    resolveOnCall,
    userNames: async ({ ids }) => {
      if (state.namesDown) throw new Error("auth is down");
      return new Map(ids.map((id) => [id, id.toUpperCase()]));
    },
    handoff,
    systemName: async () => "Checkout",
    scheduleTimeZone: async () => {
      if (state.scheduleTimeZone === "down") throw new Error("database down");
      return state.scheduleTimeZone;
    },
    owningTeam: async () => {
      if (state.failTeam) throw new Error("database down");
      return "team-1";
    },
    teamMembers: async () => ["lead"],
    notifyUsers: async (args) => {
      if (state.failNotify) throw new Error("notification platform down");
      notifications.push(args);
      // The platform dedupes per (user, idempotencyKey).
      const fresh = args.userIds.filter(
        (u) => !sentKeys.has(`${u}|${args.idempotencyKey}`),
      );
      for (const u of fresh) sentKeys.add(`${u}|${args.idempotencyKey}`);
      return fresh.map((userId) => ({
        userId,
        notificationId: args.notificationIds?.[userId] ?? `n-${userId}`,
        deliveries: state.deliveries[userId] ?? [
          {
            strategyQualifiedId: "in-app",
            strategyLabel: "In app",
            success: true,
          },
          userId === "bob"
            ? {
                strategyQualifiedId: "x.slack",
                strategyLabel: "Slack",
                success: false,
                error: "channel_not_found",
              }
            : {
                strategyQualifiedId: "x.phone",
                strategyLabel: "Phone call",
                success: true,
              },
        ],
      }));
    },
    problemIsOpen: async () => state.problemOpen,
    setResponder: async (args) => {
      responders.push(args);
    },
    mayOperatePages: async ({ userId }) => state.operators.has(userId),
    acknowledgeOnHome: async (args) => {
      homeAcks.push(args);
    },
    emit: async (hook, payload) => {
      if (state.emitDown) throw new Error("the event could not be stored");
      emitted.push({ id: hook.id, payload });
    },
    schedule: {
      step: async ({ pageId, kind, level, cycle, delaySeconds }) => {
        // Deterministic job id: a duplicate enqueue keeps the first.
        const key = `${kind}:${pageId}:${cycle}:${level}`;
        if (!queue.has(key)) {
          queue.set(key, {
            pageId,
            kind,
            level,
            cycle,
            dueAt: clock + delaySeconds * 1000,
          });
        }
      },
      handoff: async ({ pageId, attempt, delaySeconds }) => {
        const key = `${pageId}:${attempt}`;
        if (!handoffs.has(key))
          handoffs.set(key, { pageId, dueAt: clock + delaySeconds * 1000 });
      },
    },
    logger: { warn: () => {}, debug: () => {} },
    now: () => new Date(clock),
  });

  /** Advance the clock and run every due step (steps may enqueue more). */
  async function advance({ minutes }: { minutes: number }) {
    clock += minutes * 60_000;
    for (let guard = 0; guard < 100; guard++) {
      const due = [...queue.entries()].filter(([, s]) => s.dueAt <= clock);
      if (due.length === 0) return;
      for (const [key, step] of due) {
        queue.delete(key);
        if (step.kind === "notify") await service.runNotifyStep(step);
        else await service.runTimeoutStep(step);
      }
    }
  }

  /** Run every due attempt to raise or close an alert in the other tool. */
  async function runHandoffs() {
    for (const [key, job] of handoffs) {
      if (job.dueAt > clock) continue;
      handoffs.delete(key);
      await service.runHandoffStep(job);
    }
  }

  return {
    service,
    store,
    queue,
    handoffs,
    runHandoffs,
    notifications,
    emitted,
    responders,
    homeAcks,
    state,
    advance,
  };
}

const lvl = (
  userIds: string[],
  timeoutMinutes = 10,
  callFlowId: string | null = null,
) => ({
  userIds,
  timeoutMinutes,
  callFlowId,
});

const open = (
  h: ReturnType<typeof harness>,
  extra: Record<string, unknown> = {},
) =>
  h.service.openPage({
    systemId: "sys-1",
    source: "manual",
    openedByUserId: "operator",
    requirePolicy: false,
    ...extra,
  });

describe("a page whose timer ran out while no instance ran", () => {
  const twoLevels = { levels: [lvl(["alice"]), lvl(["bob"])], repeatCount: 0 };

  test("starts the level's timer again while the problem is open, then escalates", async () => {
    const h = harness({ chain: twoLevels });
    await open(h, { problemId: "p1" });
    await h.advance({ minutes: 3 * 24 * 60 });
    // Nobody is told anything right after the start ...
    expect(h.notifications.map((n) => n.userIds)).toEqual([["alice"]]);
    const page = [...h.store.pages.values()][0]!;
    expect(page.status).toBe("open");
    // ... but an outage that goes on is not forgotten.
    await h.advance({ minutes: 10 });
    expect(h.notifications.map((n) => n.userIds)).toEqual([["alice"], ["bob"]]);
  });

  test("ends quietly when the problem is over, or nobody can say", async () => {
    for (const problemId of ["p1", null]) {
      const h = harness({ chain: twoLevels });
      await open(h, problemId ? { problemId } : {});
      h.state.problemOpen = false;
      const emitted = h.emitted.length;
      await h.advance({ minutes: 14 * 24 * 60 });
      expect(h.notifications).toHaveLength(1);
      expect([...h.store.pages.values()][0]!.status).toBe("expired");
      expect(h.emitted).toHaveLength(emitted);
    }
  });

  test("a short downtime changes nothing", async () => {
    const h = harness({ chain: twoLevels });
    await open(h, { problemId: "p1" });
    await h.advance({ minutes: 45 });
    expect(h.notifications.map((n) => n.userIds)).toEqual([["alice"], ["bob"]]);
  });
});

describe("opening a page", () => {
  test("pages level 1 as a critical page with acknowledge, the call flow and an idempotency key", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice", "bob"], 10, "flow-1")], repeatCount: 0 },
    });
    const result = await open(h, { title: "Checkout is down" });
    expect(result.kind).toBe("opened");
    if (result.kind !== "opened") return;
    expect(h.notifications).toHaveLength(1);
    const sent = h.notifications[0]!;
    expect(sent).toMatchObject({
      userIds: ["alice", "bob"],
      urgency: "page",
      importance: "critical",
      title: "Checkout is down",
      callFlowId: "flow-1",
      idempotencyKey: pageNotificationKey({
        pageId: result.pageId,
        level: 0,
        cycle: 0,
      }),
      acknowledge: {
        actionId: "oncall.acknowledge-page",
        params: { systemId: "sys-1", pageId: result.pageId },
      },
    });
    const page = h.store.pages.get(result.pageId)!;
    expect(page.status).toBe("open");
    expect(page.nextEscalationAt?.getTime()).toBe(
      Date.parse("2026-03-01T10:10:00Z"),
    );
    const types = h.store.eventTypes({ pageId: result.pageId });
    expect(types).toContain("opened");
    expect(types).toContain("notified");
    expect(types).toContain("delivered");
    expect(types).toContain("delivery_failed");
    expect(h.emitted.map((e) => e.id)).toContain("oncall.page.opened");
  });

  test("one open page per system and problem: a second request returns the existing page", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    const a = await open(h, { problemId: "p1" });
    const b = await open(h, { problemId: "p1" });
    expect(a.kind).toBe("opened");
    expect(b.kind).toBe("existing");
    expect(
      a.kind === "opened" && b.kind === "existing" && a.pageId === b.pageId,
    ).toBe(true);
    expect(h.notifications).toHaveLength(1);
    // A different problem on the same system is its own page.
    expect((await open(h, { problemId: "p2" })).kind).toBe("opened");
  });

  test("a page nobody was told about is notified when its event is delivered again", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    const a = await open(h, { problemId: "p1" });
    // The pod died after it stored the page and before the first step ran.
    const page = [...h.store.pages.values()][0]!;
    page.nextEscalationAt = null;
    h.notifications.length = 0;
    const b = await open(h, { problemId: "p1" });
    expect(b.kind).toBe("existing");
    await h.advance({ minutes: 1 });
    expect(h.notifications).toHaveLength(1);
    expect(page.nextEscalationAt).not.toBeNull();
    // Once is enough.
    await open(h, { problemId: "p1" });
    expect(
      [...h.queue.values()].filter((step) => step.kind === "notify"),
    ).toEqual([]);
    expect(a.kind).toBe("opened");
  });

  test("a second request while the first still notifies sends nothing and moves no deadline", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    await open(h, { problemId: "p1" });
    const page = [...h.store.pages.values()][0]!;
    const deadline = page.nextEscalationAt!;
    // What the second request read: the page before its first step finished.
    page.nextEscalationAt = null;
    await open(h, { problemId: "p1" });
    page.nextEscalationAt = deadline;
    expect(h.notifications).toHaveLength(1);
    await h.advance({ minutes: 1 });
    expect(h.notifications).toHaveLength(1);
    expect(page.nextEscalationAt).toEqual(deadline);
  });

  test("a closed page does not block a new one for the same problem", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    const a = await open(h, { problemId: "p1" });
    if (a.kind !== "opened") throw new Error("expected opened");
    await h.service.resolve({ pageId: a.pageId });
    expect((await open(h, { problemId: "p1" })).kind).toBe("opened");
  });

  test("automatic paging needs a policy, a person may page on a schedule alone", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"])], repeatCount: 0 },
      policyId: null,
    });
    expect((await open(h, { requirePolicy: true })).kind).toBe("no-policy");
    expect(h.store.pages.size).toBe(0);
    expect((await open(h, { requirePolicy: false })).kind).toBe("opened");
  });

  test("the first on-call person becomes the problem's responder only if none is set", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice", "bob"])], repeatCount: 0 },
    });
    await open(h, { problemId: "p1", source: "problem" });
    expect(h.responders).toEqual([
      { problemId: "p1", userId: "alice", onlyIfUnset: true },
    ]);
  });

  test("a first send that fails is retried through the queue, never lost", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    h.state.failNotify = true;
    const result = await open(h);
    expect(result.kind).toBe("opened");
    expect([...h.queue.values()].map((s) => s.kind)).toEqual(["notify"]);
    h.state.failNotify = false;
    await h.advance({ minutes: 0 });
    expect(h.notifications).toHaveLength(1);
  });
});

describe("the team responsible for the system", () => {
  test("is passed on, so a phone call without a flow uses the team's default", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    await open(h);
    expect(h.notifications[0]).toMatchObject({ teamId: "team-1" });
  });

  test("a page goes out when the team cannot be read", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    h.state.failTeam = true;
    expect((await open(h)).kind).toBe("opened");
    expect(h.notifications).toHaveLength(1);
    expect(h.notifications[0]).not.toHaveProperty("teamId");
  });
});

describe("what a phone call can look up and tell times in", () => {
  test("a page names its problem and the on-call schedule's zone", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    h.state.scheduleTimeZone = "Europe/Berlin";
    await open(h, { problemId: "p1" });
    expect(h.notifications[0]).toMatchObject({
      references: [{ kind: "problems.problem", id: "p1" }],
      timeZone: "Europe/Berlin",
    });
  });

  test("a page goes out when the zone cannot be read", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    h.state.scheduleTimeZone = "down";
    expect((await open(h)).kind).toBe("opened");
    expect(h.notifications[0]).not.toHaveProperty("timeZone");
    expect(h.notifications[0]).not.toHaveProperty("references");
  });
});

describe("escalation across delayed steps", () => {
  const chain: PagingChain = {
    levels: [lvl(["alice"], 10), lvl(["bob"], 5, "flow-2"), lvl(["carol"], 5)],
    repeatCount: 1,
  };

  test("nobody answers: level 2 after the timeout, then 3, then the chain repeats, then it expires and the team is told", async () => {
    const h = harness({ chain });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    const who = () => h.notifications.map((n) => n.userIds.join(","));
    expect(who()).toEqual(["alice"]);

    await h.advance({ minutes: 9 });
    expect(who()).toEqual(["alice"]); // not yet
    await h.advance({ minutes: 1 });
    expect(who()).toEqual(["alice", "bob"]);
    expect(h.notifications[1]).toMatchObject({
      callFlowId: "flow-2",
      urgency: "page",
    });
    // One prefix at most: the alert's own title can start with one (AI-46).
    expect(h.notifications[1]!.title).toBe(
      `${h.notifications[0]!.title} (escalated)`,
    );
    expect(h.notifications[1]!.title.split(": ").length).toBeLessThanOrEqual(2);

    await h.advance({ minutes: 5 });
    await h.advance({ minutes: 5 });
    expect(who()).toEqual(["alice", "bob", "carol", "alice"]); // pass 2 starts
    await h.advance({ minutes: 10 });
    await h.advance({ minutes: 5 });
    await h.advance({ minutes: 5 });
    expect(who().slice(-4, -1)).toEqual(["alice", "bob", "carol"]);

    // After the last level of the last pass the page expires and the owning team is told.
    const page = h.store.pages.get(r.pageId)!;
    expect(page.status).toBe("expired");
    const teamNotice = h.notifications.at(-1)!;
    expect(teamNotice).toMatchObject({
      userIds: ["lead"],
      urgency: "normal",
      // It still rings phones that only take on-call alerts.
      onCall: true,
      importance: "critical",
    });
    expect(h.emitted.map((e) => e.id)).toContain("oncall.page.expired");
    expect(h.queue.size).toBe(0);
  });

  test("acknowledging stops the escalation; the pending timeout then does nothing", async () => {
    const h = harness({ chain });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    expect(
      await h.service.acknowledge({
        pageId: r.pageId,
        userId: "alice",
        via: "notification",
      }),
    ).toBe("done");
    await h.advance({ minutes: 60 });
    expect(h.notifications).toHaveLength(1);
    const page = h.store.pages.get(r.pageId)!;
    expect(page.status).toBe("acknowledged");
    expect(page.acknowledgedByUserId).toBe("alice");
    expect(page.acknowledgedVia).toBe("notification");
    expect(h.emitted.map((e) => e.id)).toContain("oncall.page.acknowledged");
    expect(h.homeAcks).toEqual([{ userId: "alice", systemId: "sys-1" }]);
  });

  test("a double acknowledge reports already; an acknowledge after resolve reports closed", async () => {
    const h = harness({ chain });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    expect(
      await h.service.acknowledge({
        pageId: r.pageId,
        userId: "alice",
        via: "ui",
      }),
    ).toBe("done");
    expect(
      await h.service.acknowledge({
        pageId: r.pageId,
        userId: "bob",
        via: "ui",
      }),
    ).toBe("already");
    await h.service.resolve({ pageId: r.pageId });
    expect(
      await h.service.acknowledge({
        pageId: r.pageId,
        userId: "bob",
        via: "ui",
      }),
    ).toBe("closed");
    expect(
      await h.service.acknowledge({ pageId: "nope", userId: "bob", via: "ui" }),
    ).toBe("not-found");
  });

  test("a triage acknowledgement does not echo back to Home (no loop)", async () => {
    const h = harness({ chain });
    await open(h);
    expect(
      await h.service.acknowledgeForSystem({
        systemId: "sys-1",
        userId: "alice",
        acknowledgedAt: new Date("2026-03-01T10:01:00Z"),
        source: "home",
      }),
    ).toBe(1);
    expect(h.homeAcks).toEqual([]);
  });

  test("acknowledging as the problem's responder", async () => {
    const h = harness({ chain });
    await open(h, { problemId: "p1", source: "problem" });
    const page = [...h.store.pages.values()][0]!;
    await h.service.acknowledge({ pageId: page.id, userId: "dave", via: "ui" });
    expect(h.responders.at(-1)).toEqual({
      problemId: "p1",
      userId: "dave",
      onlyIfUnset: false,
    });
  });

  test("a late or duplicated timeout job is harmless; a duplicated notify sends once", async () => {
    const h = harness({ chain });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    await h.advance({ minutes: 10 }); // escalates to bob
    expect(h.notifications).toHaveLength(2);
    // The same two jobs delivered again (queue at-least-once).
    expect(
      await h.service.runTimeoutStep({ pageId: r.pageId, level: 0, cycle: 0 }),
    ).toBe("noop");
    await h.service.runNotifyStep({ pageId: r.pageId, level: 1, cycle: 0 });
    expect(
      h.notifications.filter((n) => n.userIds.join() === "bob").length,
    ).toBeGreaterThanOrEqual(1);
    // The platform dedupe keeps bob's page single; the page stays at level 1.
    expect(h.store.pages.get(r.pageId)!.currentLevel).toBe(1);
    // A notify for an earlier position is superseded.
    expect(
      await h.service.runNotifyStep({ pageId: r.pageId, level: 0, cycle: 0 }),
    ).toBe("noop");
  });

  test("resolving ends the page and its timers", async () => {
    const h = harness({ chain });
    const r = await open(h, { problemId: "p1", source: "problem" });
    if (r.kind !== "opened") throw new Error("expected opened");
    expect(await h.service.resolveForProblem({ problemId: "p1" })).toBe(1);
    await h.advance({ minutes: 60 });
    expect(h.notifications).toHaveLength(1);
    expect(h.store.pages.get(r.pageId)!.status).toBe("resolved");
    expect(await h.service.resolveForProblem({ problemId: "p1" })).toBe(0);
  });

  test("an incident resolving resolves the pages raised for it, and only those", async () => {
    const h = harness({ chain });
    const mine = await open(h, { incidentId: "inc-1" });
    const other = await open(h, { incidentId: "inc-2", systemId: "sys-2" });
    if (mine.kind !== "opened" || other.kind !== "opened")
      throw new Error("expected opened");
    expect(await h.service.resolveForIncident({ incidentId: "inc-1" })).toBe(1);
    expect(h.store.pages.get(mine.pageId)!.status).toBe("resolved");
    expect(h.store.pages.get(other.pageId)!.status).toBe("open");
    expect(await h.service.resolveForIncident({ incidentId: "inc-1" })).toBe(0);
  });

  test("answering one alert leaves the system's other alerts to their people", async () => {
    const h = harness({ chain });
    await open(h, { problemId: "p1" });
    const other = await open(h, { problemId: "p2" });
    if (other.kind !== "opened") throw new Error("expected opened");
    // What Home announces after the first alert was answered.
    expect(
      await h.service.acknowledgeForSystem({
        systemId: "sys-1",
        userId: "alice",
        acknowledgedAt: new Date("2026-03-01T10:01:00Z"),
        source: "alert",
      }),
    ).toBe(0);
    expect(h.store.pages.get(other.pageId)!.status).toBe("open");
  });

  test("Home acknowledges only what was open then and what the person may answer", async () => {
    const h = harness({ chain });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    const onHome = (args: { userId: string; at: string }) =>
      h.service.acknowledgeForSystem({
        systemId: "sys-1",
        userId: args.userId,
        acknowledgedAt: new Date(args.at),
        source: "home",
      });
    // Opened after the acknowledgement: nobody has seen this one.
    expect(await onHome({ userId: "alice", at: "2026-03-01T09:59:00Z" })).toBe(
      0,
    );
    // May acknowledge problems, but not respond to on-call alerts.
    expect(await onHome({ userId: "viewer", at: "2026-03-01T10:01:00Z" })).toBe(
      0,
    );
    expect(h.store.pages.get(r.pageId)!.status).toBe("open");
    // Notified of this alert: may answer it without the capability.
    h.state.operators.clear();
    expect(await onHome({ userId: "alice", at: "2026-03-01T10:01:00Z" })).toBe(
      1,
    );
  });

  test("Home acknowledging a system acknowledges its open pages once", async () => {
    const h = harness({ chain });
    await open(h);
    expect(
      await h.service.acknowledgeForSystem({
        systemId: "sys-1",
        userId: "alice",
        acknowledgedAt: new Date("2026-03-01T10:01:00Z"),
        source: "home",
      }),
    ).toBe(1);
    expect(
      await h.service.acknowledgeForSystem({
        systemId: "sys-1",
        userId: "bob",
        acknowledgedAt: new Date("2026-03-01T10:01:00Z"),
        source: "home",
      }),
    ).toBe(0);
  });
});

describe("policy and people change while a page is open", () => {
  test("a policy edited mid-page is read fresh at the next step", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"], 10), lvl(["bob"], 10)], repeatCount: 0 },
    });
    await open(h);
    // The policy gains a level and replaces level 2's person before the timeout.
    h.state.chain = {
      levels: [lvl(["alice"], 10), lvl(["zed"], 10), lvl(["yan"], 10)],
      repeatCount: 0,
    };
    await h.advance({ minutes: 10 });
    expect(h.notifications.at(-1)!.userIds).toEqual(["zed"]);
    await h.advance({ minutes: 10 });
    expect(h.notifications.at(-1)!.userIds).toEqual(["yan"]);
  });

  test("a policy shortened below the page's level ends the page instead of crashing", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"], 10), lvl(["bob"], 10)], repeatCount: 0 },
    });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    await h.advance({ minutes: 10 }); // at level 2 (bob)
    h.state.chain = { levels: [lvl(["alice"], 10)], repeatCount: 0 };
    await h.advance({ minutes: 10 });
    expect(h.store.pages.get(r.pageId)!.status).toBe("expired");
  });

  test("a removed user is not paged and an emptied level is skipped with a timeline note", async () => {
    const h = harness({
      chain: {
        levels: [lvl(["alice"], 10), lvl(["gone"], 10), lvl(["carol"], 10)],
        repeatCount: 0,
      },
    });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    h.state.removedUsers.add("gone");
    await h.advance({ minutes: 10 });
    expect(h.notifications.at(-1)!.userIds).toEqual(["carol"]);
    expect(h.store.eventTypes({ pageId: r.pageId })).toContain("skipped_level");
  });

  test("nobody on call at all: the page expires at once and says so", async () => {
    const h = harness({ chain: { levels: [lvl([])], repeatCount: 2 } });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    expect(h.store.pages.get(r.pageId)!.status).toBe("expired");
    expect(h.store.eventTypes({ pageId: r.pageId })).toEqual(
      expect.arrayContaining(["skipped_level", "expired"]),
    );
  });
});

describe("responder side effects", () => {
  test("a failing responder write never fails the page and leaves no responder note", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    (h.service as never as { deps: PagingDeps }).deps.setResponder =
      async () => {
        throw new Error("403");
      };
    const r = await open(h, { problemId: "p1", source: "problem" });
    if (r.kind !== "opened") throw new Error("expected opened");
    expect(
      await h.service.acknowledge({
        pageId: r.pageId,
        userId: "alice",
        via: "ui",
      }),
    ).toBe("done");
    expect(h.store.eventTypes({ pageId: r.pageId })).not.toContain(
      "responder_assigned",
    );
  });
});

describe("the alert in another tool", () => {
  const chain = { levels: [lvl(["alice"], 10)], repeatCount: 0 };
  /** Another tool that keeps its alerts, and can be down. */
  function otherTool() {
    const alerts = new Map<string, "open" | "closed">();
    const tool = {
      alerts,
      down: false,
      calls: 0,
      handoff: {
        open: async ({ page, onTarget }) => {
          tool.calls += 1;
          await onTarget({
            providerId: "x.y",
            connectionId: "c",
            secretName: "s",
          });
          if (tool.down) throw new Error("provider down: SECRET-KEY");
          alerts.set(page.id, "open");
          return { externalAlertId: page.id, provider: "GoAlert" };
        },
        close: async ({ page }) => {
          tool.calls += 1;
          if (tool.down) throw new Error("provider down: SECRET-KEY");
          alerts.set(page.externalAlertId ?? page.id, "closed");
        },
      } satisfies PagingDeps["handoff"],
    };
    return tool;
  }
  const openWith = async (tool: ReturnType<typeof otherTool>) => {
    const h = harness({ chain, handoff: tool.handoff });
    const r = await open(h, { problemId: "p1" });
    if (r.kind !== "opened") throw new Error("expected opened");
    const notes = () =>
      h.store.events
        .filter((e) => e.type === "note" || e.type === "sync_failed")
        .map((e) => e.detail);
    return { h, pageId: r.pageId, notes };
  };

  test("arms an alert still to hand off again at start", async () => {
    const tool = otherTool();
    const { h } = await openWith(tool);
    // A restart lost the job; the row still says it is due.
    h.handoffs.clear();
    expect(await h.service.rearmTimers({ limit: 10 })).toBeGreaterThan(0);
    await h.runHandoffs();
    expect(tool.calls).toBe(1);
  });
  const ack = (h: ReturnType<typeof harness>, pageId: string) =>
    h.service.acknowledge({ pageId, userId: "alice", via: "ui" });

  test("is raised with the page and closed on acknowledge, and both are on the timeline", async () => {
    const tool = otherTool();
    const { h, pageId, notes } = await openWith(tool);
    await h.runHandoffs();
    expect(tool.alerts.get(pageId)).toBe("open");
    await ack(h, pageId);
    await h.runHandoffs();
    expect(tool.alerts.get(pageId)).toBe("closed");
    expect(notes()).toEqual([
      "Also raised in GoAlert",
      "Closed in the external provider",
    ]);
    expect(h.store.pages.get(pageId)).toMatchObject({
      handoffDueAt: null,
      externalClosedAt: expect.any(Date),
    });
  });

  test("the people on call are alerted without waiting for it", async () => {
    const tool = otherTool();
    const { h } = await openWith(tool);
    expect(h.notifications).toHaveLength(1);
    expect(tool.calls).toBe(0);
  });

  test("is closed when the page expires or its problem is over", async () => {
    for (const end of ["expire", "resolve"]) {
      const tool = otherTool();
      const { h, pageId } = await openWith(tool);
      await h.runHandoffs();
      if (end === "expire") await h.advance({ minutes: 11 });
      else await h.service.resolveForProblem({ problemId: "p1" });
      await h.runHandoffs();
      expect(tool.alerts.get(pageId)).toBe("closed");
    }
  });

  test("a close that fails is not called closed, and is tried again until it works", async () => {
    const tool = otherTool();
    const { h, pageId, notes } = await openWith(tool);
    await h.runHandoffs();
    tool.down = true;
    await ack(h, pageId);
    await h.runHandoffs();
    expect(notes()).toEqual([
      "Also raised in GoAlert",
      "Closing the alert in the external alert provider failed",
    ]);
    tool.down = false;
    await h.advance({ minutes: 1 });
    await h.runHandoffs();
    expect(tool.alerts.get(pageId)).toBe("closed");
    expect(notes().at(-1)).toBe("Closed in the external provider");
  });

  test("gives up after a number of attempts and asks a person to close it", async () => {
    const tool = otherTool();
    const { h, pageId, notes } = await openWith(tool);
    await h.runHandoffs();
    tool.down = true;
    await ack(h, pageId);
    for (let i = 0; i < 20; i++) {
      await h.runHandoffs();
      await h.advance({ minutes: 60 });
    }
    expect(tool.calls).toBe(1 + HANDOFF_MAX_ATTEMPTS);
    expect(notes().at(-1)).toContain("Close it there yourself");
    expect(notes().join()).not.toContain("SECRET-KEY");
    expect(h.store.pages.get(pageId)!.handoffDueAt).toBeNull();
  });

  test("a raise that fails is tried again, and never fails the page", async () => {
    const tool = otherTool();
    tool.down = true;
    const { h, pageId, notes } = await openWith(tool);
    await h.runHandoffs();
    expect(h.notifications).toHaveLength(1);
    expect(notes()).toEqual(["Raising the alert in the other tool failed"]);
    tool.down = false;
    await h.advance({ minutes: 1 });
    await h.runHandoffs();
    expect(tool.alerts.get(pageId)).toBe("open");
  });

  test("an alert that may have been raised without an answer is closed too", async () => {
    const tool = otherTool();
    tool.down = true;
    const { h, pageId } = await openWith(tool);
    await h.runHandoffs();
    tool.down = false;
    await ack(h, pageId);
    await h.runHandoffs();
    expect(tool.alerts.get(pageId)).toBe("closed");
  });

  test("raising it was given up: answering the page still closes what may be there", async () => {
    const tool = otherTool();
    tool.down = true;
    const { h, pageId, notes } = await openWith(tool);
    for (let i = 0; i < HANDOFF_MAX_ATTEMPTS; i++) {
      await h.service.runHandoffStep({ pageId });
      h.store.pages.get(pageId)!.handoffDueAt &&= new Date(0);
    }
    expect(notes().at(-1)).toContain("Giving up on raising");
    expect(h.store.pages.get(pageId)!.handoffDueAt).toBeNull();
    tool.down = false;
    await ack(h, pageId);
    await h.runHandoffs();
    expect(tool.alerts.get(pageId)).toBe("closed");
  });

  test("is closed at once when the clock of the server that does it is a little behind", async () => {
    const tool = otherTool();
    const { h, pageId } = await openWith(tool);
    await h.runHandoffs();
    await ack(h, pageId);
    await h.advance({ minutes: -2 / 60 });
    await h.service.runHandoffStep({ pageId });
    expect(tool.alerts.get(pageId)).toBe("closed");
  });

  test("a page answered before it was raised raises nothing", async () => {
    const tool = otherTool();
    const { h, pageId } = await openWith(tool);
    await ack(h, pageId);
    await h.runHandoffs();
    expect(tool.calls).toBe(0);
    expect(h.store.pages.get(pageId)!.handoffDueAt).toBeNull();
  });

  test("the sweep finds an attempt whose job was lost", async () => {
    const tool = otherTool();
    const { h, pageId } = await openWith(tool);
    h.handoffs.clear();
    await h.advance({ minutes: 2 });
    expect(await h.service.sweepHandoffs({ graceMs: 30_000, limit: 10 })).toBe(
      1,
    );
    await h.runHandoffs();
    expect(tool.alerts.get(pageId)).toBe("open");
  });

  test("deleting the system closes it, and keeps the page until that worked", async () => {
    const tool = otherTool();
    const { h, pageId } = await openWith(tool);
    await h.runHandoffs();
    tool.down = true;
    await h.service.endForDeletedSystem({ systemId: "sys-1" });
    expect(h.store.pages.get(pageId)).toMatchObject({
      status: "resolved",
      systemDeletedAt: expect.any(Date),
    });
    tool.down = false;
    await h.advance({ minutes: 1 });
    await h.runHandoffs();
    expect(tool.alerts.get(pageId)).toBe("closed");
    expect(await h.service.purgeDeletedSystems()).toBe(1);
    expect(h.store.pages.size).toBe(0);
  });
});

describe("a problem that starts again", () => {
  const chain = { levels: [lvl(["alice"], 10)], repeatCount: 0 };
  const at = (minute: number) =>
    new Date(Date.parse("2026-03-01T10:00:00Z") + minute * 60_000);
  const openFor = (
    h: ReturnType<typeof harness>,
    episode: number,
    since: Date,
  ) =>
    open(h, {
      problemId: "p1",
      source: "problem",
      occurrence: { episode, since },
    });

  test("gets a page every time it starts, and one per time", async () => {
    const h = harness({ chain });
    expect((await openFor(h, 1, at(0))).kind).toBe("opened");
    expect((await openFor(h, 1, at(0))).kind).toBe("existing");
    await h.service.resolveForProblem({ problemId: "p1" });
    // The event of the first time comes late: no second page for it.
    expect((await openFor(h, 1, at(0))).kind).toBe("existing");
    expect((await openFor(h, 2, at(5))).kind).toBe("opened");
    expect(h.notifications).toHaveLength(2);
  });

  test("ends a page left over from the last time, and keeps the one of this time", async () => {
    const h = harness({ chain });
    const first = await openFor(h, 1, at(0));
    const second = await openFor(h, 2, at(5));
    if (first.kind !== "opened" || second.kind !== "opened")
      throw new Error("expected opened");
    expect(h.store.pages.get(first.pageId)!.status).toBe("resolved");
    // The event that the first time was over arrives after the second started.
    expect(
      await h.service.resolveForProblem({ problemId: "p1", episode: 2 }),
    ).toBe(0);
    expect(h.store.pages.get(second.pageId)!.status).toBe("open");
  });

  test("a page somebody raised for the problem counts for this time", () => {
    const page = { status: "resolved", problemEpisode: null, openedAt: at(5) };
    const covers = (since: Date) =>
      coversOccurrence({ page, occurrence: { episode: 2, since } });
    expect(covers(at(0))).toBe(true);
    expect(covers(at(10))).toBe(false);
  });
});

describe("a schedule that cannot be read", () => {
  const unreadable = (timeoutMinutes = 10) => ({
    ...lvl([], timeoutMinutes),
    unreadable: true,
  });
  const details = (h: ReturnType<typeof harness>) =>
    h.store.events
      .filter((e) => e.type === "skipped_level")
      .map((e) => [e.level, e.detail]);

  test("does not stop a problem from paging the people of the next level", async () => {
    const h = harness({
      chain: { levels: [unreadable(), lvl(["bob"])], repeatCount: 0 },
    });
    const r = await open(h, {
      source: "problem",
      problemId: "p1",
      requirePolicy: true,
    });
    expect(r.kind).toBe("opened");
    expect(h.notifications.map((n) => n.userIds)).toEqual([["bob"]]);
    expect(details(h)).toEqual([[0, "schedule-unreadable"]]);
  });

  test("is asked again before the page is given up", async () => {
    const h = harness({
      chain: {
        levels: [lvl(["alice"]), unreadable(), lvl(["carol"])],
        repeatCount: 0,
      },
    });
    await open(h);
    await h.advance({ minutes: 10 });
    expect(h.notifications.at(-1)!.userIds).toEqual(["carol"]);
    h.state.chain = {
      levels: [lvl(["alice"]), lvl(["bob"]), lvl(["carol"])],
      repeatCount: 0,
    };
    await h.advance({ minutes: 10 });
    expect(h.notifications.at(-1)!.userIds).toEqual(["bob"]);
    expect([...h.store.pages.values()][0]!.status).toBe("open");
  });

  test("keeps the page open while it is the only one left, tells the team once, and alerts as soon as it can", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"]), unreadable()], repeatCount: 0 },
    });
    await open(h, { problemId: "p1" });
    await h.advance({ minutes: 10 });
    for (let i = 0; i < 5; i++) await h.advance({ minutes: 1 });
    expect([...h.store.pages.values()][0]!.status).toBe("open");
    expect(h.notifications.map((n) => n.userIds.join())).toEqual([
      "alice",
      "lead",
    ]);
    expect(details(h)).toHaveLength(1);
    h.state.chain = { levels: [lvl(["alice"]), lvl(["bob"])], repeatCount: 0 };
    await h.advance({ minutes: 1 });
    expect(h.notifications.at(-1)!.userIds).toEqual(["bob"]);
  });

  test("on the first level the sweep starts the page once it can be read", async () => {
    const h = harness({ chain: { levels: [unreadable()], repeatCount: 0 } });
    await open(h, { source: "problem", problemId: "p1" });
    const page = [...h.store.pages.values()][0]!;
    expect(page).toMatchObject({ status: "open", nextEscalationAt: null });
    h.state.chain = { levels: [lvl(["alice"])], repeatCount: 0 };
    await h.advance({ minutes: 1 });
    await h.service.sweepOverdue({ graceMs: 30_000, limit: 10 });
    await h.advance({ minutes: 0 });
    expect(h.notifications.at(-1)!.userIds).toEqual(["alice"]);
    expect(page.nextEscalationAt).not.toBeNull();
  });

  test("does not keep a page open for ever", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"]), unreadable()], repeatCount: 0 },
    });
    await open(h, { problemId: "p1" });
    for (let i = 0; i < 25 * 4; i++) await h.advance({ minutes: 15 });
    expect([...h.store.pages.values()][0]!.status).toBe("expired");
  });

  test("a person who pages is told at once that nobody can be reached", async () => {
    const h = harness({ chain: { levels: [unreadable()], repeatCount: 0 } });
    expect((await open(h)).kind).toBe("unknown");
    expect(h.store.pages.size).toBe(0);
  });
});

describe("a change and what announces it", () => {
  const chain = {
    levels: [lvl(["alice"], 10), lvl(["bob"], 10)],
    repeatCount: 0,
  };

  test("happen together or not at all", async () => {
    const h = harness({ chain });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    h.state.emitDown = true;
    const ack = () =>
      h.service.acknowledge({ pageId: r.pageId, userId: "alice", via: "ui" });
    await expect(ack()).rejects.toThrow("could not be stored");
    expect(h.store.pages.get(r.pageId)!.status).toBe("open");
    h.state.emitDown = false;
    expect(await ack()).toBe("done");
    expect(h.emitted.map((e) => e.id)).toContain("oncall.page.acknowledged");
  });

  test("an escalation whose event could not be stored is tried again without alerting anybody twice", async () => {
    const h = harness({ chain });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    h.state.emitDown = true;
    await expect(h.advance({ minutes: 10 })).rejects.toThrow();
    h.state.emitDown = false;
    await h.service.runTimeoutStep({ pageId: r.pageId, level: 0, cycle: 0 });
    expect(h.store.pages.get(r.pageId)!.currentLevel).toBe(1);
    expect(
      h.emitted.filter((e) => e.id === "oncall.page.escalated"),
    ).toHaveLength(1);
    expect(
      h.store.events.filter((e) => e.type === "notified" && e.userId === "bob"),
    ).toHaveLength(1);
  });

  test("a failed lookup of a name does not stop an answer", async () => {
    const h = harness({ chain });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    h.state.namesDown = true;
    expect(
      await h.service.acknowledge({
        pageId: r.pageId,
        userId: "alice",
        via: "ui",
      }),
    ).toBe("done");
  });
});

describe("the sweep", () => {
  test("starts a page whose first notification could never be sent", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    h.state.failNotify = true;
    await open(h, { problemId: "p1" });
    h.queue.clear(); // the queue gave up on the step
    h.state.failNotify = false;
    for (const minutes of [1, 90]) {
      await h.advance({ minutes });
      expect(await h.service.sweepOverdue({ graceMs: 30_000, limit: 10 })).toBe(
        1,
      );
      if (minutes === 1) h.queue.clear();
    }
    // Late, but the problem is still open and nobody knows about it.
    await h.advance({ minutes: 0 });
    expect(h.notifications.map((n) => n.userIds)).toEqual([["alice"]]);
  });

  test("arms the timers again at start, so a lost one is not late", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"], 10), lvl(["bob"], 10)], repeatCount: 0 },
    });
    await open(h);
    h.queue.clear(); // a restart lost the delayed job
    await h.advance({ minutes: 4 });
    expect(await h.service.rearmTimers({ limit: 10 })).toBe(1);
    await h.advance({ minutes: 5 });
    expect(h.notifications).toHaveLength(1); // not before its time
    await h.advance({ minutes: 1 });
    expect(h.notifications.map((n) => n.userIds)).toEqual([["alice"], ["bob"]]);
  });

  test("an overdue timer armed at start runs at once, without the grace", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"], 10), lvl(["bob"], 10)], repeatCount: 0 },
    });
    await open(h);
    h.queue.clear();
    await h.advance({ minutes: 10 });
    await h.service.rearmTimers({ limit: 10 });
    await h.advance({ minutes: 0 });
    expect(h.notifications.map((n) => n.userIds)).toEqual([["alice"], ["bob"]]);
  });

  test("re-arms the timeout of an open page whose delayed job was lost", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"], 10), lvl(["bob"], 10)], repeatCount: 0 },
    });
    await open(h);
    h.queue.clear(); // Redis lost the delayed job
    await h.advance({ minutes: 11 });
    expect(h.notifications).toHaveLength(1); // nothing happens by itself...
    expect(await h.service.sweepOverdue({ graceMs: 30_000, limit: 10 })).toBe(
      1,
    );
    await h.advance({ minutes: 0 });
    expect(h.notifications.at(-1)!.userIds).toEqual(["bob"]); // ...the sweep recovers it
  });

  test("leaves pages that are not overdue, acknowledged or resolved alone", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"], 10)], repeatCount: 0 },
    });
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    expect(await h.service.sweepOverdue({ graceMs: 30_000, limit: 10 })).toBe(
      0,
    );
    await h.service.acknowledge({
      pageId: r.pageId,
      userId: "alice",
      via: "ui",
    });
    h.queue.clear();
    await h.advance({ minutes: 30 });
    expect(await h.service.sweepOverdue({ graceMs: 30_000, limit: 10 })).toBe(
      0,
    );
  });
});

describe("answers given in a phone call", () => {
  const twoLevels: PagingChain = {
    levels: [lvl(["alice", "dave"], 10), lvl(["carol"], 10)],
    repeatCount: 0,
  };

  /** The notification id the platform gave a person at a level of a page. */
  function notificationOf({
    h,
    pageId,
    userId,
    level = 0,
  }: {
    h: ReturnType<typeof harness>;
    pageId: string;
    userId: string;
    level?: number;
  }): string {
    const event = h.store.events.find(
      (e) =>
        e.pageId === pageId &&
        e.type === "notified" &&
        e.userId === userId &&
        e.level === level,
    );
    if (!event?.notificationId) throw new Error("no notification recorded");
    return event.notificationId;
  }

  const answer = (
    h: ReturnType<typeof harness>,
    args: { pageId: string; userId: string; outcome: string; level?: number },
  ) =>
    h.service.handleCallFinished({
      call: {
        notificationId: notificationOf({ h, ...args }),
        outcome: args.outcome,
      },
    });

  const who = (h: ReturnType<typeof harness>) =>
    h.notifications.map((n) => n.userIds.join(","));

  const opened = async (h: ReturnType<typeof harness>) => {
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    return r.pageId;
  };

  test("somebody who answers while others are still being reached is known to be alerted", async () => {
    const h = harness({ chain: twoLevels });
    const deps = (h.service as never as { deps: PagingDeps }).deps;
    const send = deps.notifyUsers;
    const outcomes: unknown[] = [];
    let retry: (() => Promise<unknown>) | undefined;
    deps.notifyUsers = async (args) => {
      if (args.urgency === "page" && !retry) {
        const pageId = [...h.store.pages.keys()][0]!;
        expect(
          await h.store.pageIdsNotifiedTo({
            userId: "alice",
            pageIds: [pageId],
          }),
        ).toEqual(new Set([pageId]));
        outcomes.push(
          await answer(h, { pageId, userId: "alice", outcome: "decline" }),
        );
        retry = () =>
          answer(h, { pageId, userId: "dave", outcome: "escalate" });
        await expect(retry()).rejects.toThrow(StepStillSendingError);
      }
      return send(args);
    };
    await opened(h);
    expect(outcomes).toEqual(["recorded"]);
    // The press is delivered again once everybody at the step was reached.
    expect(await retry!()).toBe("escalated");
    expect(who(h)).toEqual(["alice,dave", "carol"]);
    expect(
      h.store.events.filter((e) => e.type === "escalate_requested"),
    ).toHaveLength(1);
  });

  test("Escalate pages the next level right away, whoever else is still being reached", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    expect(
      await answer(h, { pageId, userId: "alice", outcome: "escalate" }),
    ).toBe("escalated");
    expect(who(h)).toEqual(["alice,dave", "carol"]);
    expect(h.store.pages.get(pageId)!.currentLevel).toBe(1);
    expect(h.store.eventTypes({ pageId })).toContain("escalate_requested");
    const escalated = h.store.events.find((e) => e.type === "escalated");
    expect(escalated).toMatchObject({ detail: "requested", userId: "alice" });
    expect(
      h.emitted.find((e) => e.id === "oncall.page.escalated")?.payload,
    ).toMatchObject({ level: 1, reason: "requested" });
    // The old level's timer is stale and the new level starts its own.
    await h.advance({ minutes: 9 });
    expect(who(h)).toEqual(["alice,dave", "carol"]);
  });

  test("somebody else at the earlier level can still acknowledge after an Escalate", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    await answer(h, { pageId, userId: "alice", outcome: "escalate" });
    expect(
      await h.service.acknowledge({ pageId, userId: "dave", via: "voice" }),
    ).toBe("done");
    expect(h.store.pages.get(pageId)!.status).toBe("acknowledged");
  });

  test("Decline only records it: nothing escalates and the level's timer decides", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    expect(
      await answer(h, { pageId, userId: "alice", outcome: "decline" }),
    ).toBe("recorded");
    expect(
      await answer(h, { pageId, userId: "dave", outcome: "decline" }),
    ).toBe("recorded");
    expect(
      h.store.eventTypes({ pageId }).filter((t) => t === "declined"),
    ).toHaveLength(2);
    expect(who(h)).toEqual(["alice,dave"]);
    expect(
      h.emitted.filter((e) => e.id === "oncall.page.declined"),
    ).toHaveLength(2);
    await h.advance({ minutes: 9 });
    expect(who(h)).toEqual(["alice,dave"]);
    await h.advance({ minutes: 1 });
    expect(who(h)).toEqual(["alice,dave", "carol"]);
  });

  test("an escalate on the last level with no repeat expires the page and tells the team", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"], 10)], repeatCount: 0 },
    });
    const pageId = await opened(h);
    expect(
      await answer(h, { pageId, userId: "alice", outcome: "escalate" }),
    ).toBe("expired");
    expect(h.store.pages.get(pageId)!.status).toBe("expired");
    expect(h.store.events.find((e) => e.type === "expired")).toMatchObject({
      detail: "requested",
      userId: "alice",
    });
    expect(h.notifications.at(-1)).toMatchObject({ userIds: ["lead"] });
    expect(h.emitted.map((e) => e.id)).toContain("oncall.page.expired");
  });

  test("an escalate on the last level with a repeat starts the chain again", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"], 10)], repeatCount: 1 },
    });
    const pageId = await opened(h);
    expect(
      await answer(h, { pageId, userId: "alice", outcome: "escalate" }),
    ).toBe("escalated");
    const page = h.store.pages.get(pageId)!;
    expect(page).toMatchObject({ status: "open", cycle: 1 });
    expect(who(h)).toEqual(["alice", "alice"]);
  });

  test("simultaneous escalate presses escalate exactly once", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    const results = await Promise.all([
      answer(h, { pageId, userId: "alice", outcome: "escalate" }),
      answer(h, { pageId, userId: "dave", outcome: "escalate" }),
      answer(h, { pageId, userId: "dave", outcome: "escalate" }),
      answer(h, { pageId, userId: "alice", outcome: "escalate" }),
    ]);
    expect(results.filter((x) => x === "escalated")).toHaveLength(1);
    expect(who(h)).toEqual(["alice,dave", "carol"]);
    expect(h.store.events.filter((e) => e.type === "escalated")).toHaveLength(
      1,
    );
    expect(
      h.emitted.filter((e) => e.id === "oncall.page.escalated"),
    ).toHaveLength(1);
  });

  test("an escalate press of an earlier level does not move a page that is further on", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    await h.advance({ minutes: 10 }); // timer: level 2
    expect(
      await answer(h, { pageId, userId: "alice", outcome: "escalate" }),
    ).toBe("stale");
    expect(h.store.pages.get(pageId)!.currentLevel).toBe(1);
  });

  test("an answer after somebody acknowledged (or after the page closed) does nothing", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    await h.service.acknowledge({ pageId, userId: "dave", via: "voice" });
    const before = h.store.events.length;
    expect(
      await answer(h, { pageId, userId: "alice", outcome: "escalate" }),
    ).toBe("ignored");
    expect(
      await answer(h, { pageId, userId: "alice", outcome: "decline" }),
    ).toBe("ignored");
    expect(h.store.events).toHaveLength(before);
    expect(who(h)).toEqual(["alice,dave"]);
  });

  test("a redelivered answer records and announces nothing twice", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    await answer(h, { pageId, userId: "alice", outcome: "decline" });
    await answer(h, { pageId, userId: "alice", outcome: "decline" });
    expect(h.store.events.filter((e) => e.type === "declined")).toHaveLength(1);
    expect(
      h.emitted.filter((e) => e.id === "oncall.page.declined"),
    ).toHaveLength(1);
  });

  test("calls that ended in no answer, a hang up or an acknowledgement are ignored here", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    for (const outcome of ["timeout", "hangup", "acknowledge", null]) {
      expect(
        await h.service.handleCallFinished({
          call: {
            notificationId: notificationOf({ h, pageId, userId: "alice" }),
            outcome,
          },
        }),
      ).toBe("ignored");
    }
    expect(who(h)).toEqual(["alice,dave"]);
  });

  test("a call that is not about a page is ignored", async () => {
    const h = harness({ chain: twoLevels });
    expect(
      await h.service.handleCallFinished({
        call: { notificationId: "unknown", outcome: "escalate" },
      }),
    ).toBe("ignored");
  });

  test("the outcome of the call is part of the page, also after it was closed", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    const finished = (args: {
      userId: string;
      status: string;
      outcome?: string;
      detail?: string;
      willRetry?: boolean;
    }) =>
      h.service.handleCallFinished({
        call: {
          outcome: null,
          ...args,
          notificationId: notificationOf({ h, pageId, userId: args.userId }),
        },
      });
    const events = () =>
      h.store.events
        .filter((e) => e.type === "delivered" || e.type === "delivery_failed")
        .filter((e) => e.channel === "Phone call" && e.notificationId)
        .map(({ type, userId, detail }) => ({ type, userId, detail }));
    const before = events().length;

    const busy = {
      userId: "alice",
      status: "busy",
      detail: "The line was busy",
    };
    expect(await finished({ ...busy, willRetry: true })).toBe("ignored");
    expect(await finished({ userId: "alice", status: CALL_NOT_NEEDED })).toBe(
      "ignored",
    );
    expect(events()).toHaveLength(before);
    expect(await finished(busy)).toBe("recorded");
    expect(await finished(busy)).toBe("ignored");

    await h.service.acknowledge({ pageId, userId: "dave", via: "voice" });
    expect(
      await finished({
        userId: "dave",
        status: "completed",
        outcome: "acknowledge",
      }),
    ).toBe("recorded");
    expect(events().slice(before)).toMatchObject([
      { type: "delivery_failed", userId: "alice", detail: "The line was busy" },
      { type: "delivered", userId: "dave" },
    ]);
  });
});

describe("a level that reached nobody outside the app", () => {
  const inApp = {
    strategyQualifiedId: IN_APP_DELIVERY_ID,
    strategyLabel: "In app",
    success: true,
  };
  const noChannel = {
    strategyQualifiedId: NO_CHANNEL_DELIVERY_ID,
    strategyLabel: "Outside the app",
    success: false,
    error: "No channel is set up",
  };
  const phone = (over: Partial<PageDelivery>): PageDelivery => ({
    strategyQualifiedId: "x.phone",
    strategyLabel: "Phone call",
    success: false,
    ...over,
  });
  const run = async ({
    levels,
    repeatCount = 0,
    deliveries,
  }: {
    levels: PagingChain["levels"];
    repeatCount?: number;
    deliveries: Record<string, PageDelivery[]>;
  }) => {
    const h = harness({ chain: { levels, repeatCount } });
    h.state.deliveries = deliveries;
    const result = await open(h);
    if (result.kind !== "opened") throw new Error("expected opened");
    const page = h.store.pages.get(result.pageId)!;
    return {
      h,
      waits:
        (page.nextEscalationAt!.getTime() -
          Date.parse("2026-03-01T10:00:00Z")) /
        60_000,
      types: h.store.eventTypes({ pageId: result.pageId }),
    };
  };

  test("alerts the next level after a short wait and says why", async () => {
    for (const failed of [noChannel, phone({ error: "no answer" })]) {
      const { h, waits, types } = await run({
        levels: [lvl(["alice"], 15), lvl(["carol"], 15)],
        deliveries: { alice: [inApp, failed] },
      });
      expect(waits).toBe(2);
      expect(types).toContain("note");
      await h.advance({ minutes: 2 });
      expect(h.notifications.map((n) => n.userIds)).toEqual([
        ["alice"],
        ["carol"],
      ]);
      // Carol was reached, so her level gets its full time.
      await h.advance({ minutes: 14 });
      expect([...h.store.pages.values()][0]!.status).toBe("open");
    }
  });

  test("keeps the level's time while somebody was or may still be reached", async () => {
    const cases: Array<Record<string, PageDelivery[]>> = [
      { alice: [inApp, noChannel], dave: [inApp, phone({ success: true })] },
      // Still being sent, or tried again.
      {
        alice: [inApp, phone({ pending: true, error: "Not sent yet" })],
        dave: [inApp, noChannel],
      },
      // Handed over, the channel reports later.
      {
        alice: [inApp, phone({ success: true, pending: true })],
        dave: [inApp, noChannel],
      },
    ];
    for (const deliveries of cases) {
      const { waits, types } = await run({
        levels: [lvl(["alice", "dave"], 15), lvl(["carol"], 15)],
        deliveries,
      });
      expect(waits).toBe(15);
      expect(types).not.toContain("note");
    }
  });

  test("a delivery that is not known yet is not shown as delivered", async () => {
    const { types } = await run({
      levels: [lvl(["alice"], 15)],
      deliveries: { alice: [phone({ success: true, pending: true })] },
    });
    expect(types).not.toContain("delivered");
    expect(types).not.toContain("delivery_failed");
  });

  test("never waits longer than the level itself, and the last step keeps its time", async () => {
    const deliveries = { alice: [inApp, noChannel] };
    expect(
      (await run({ levels: [lvl(["alice"], 1), lvl(["carol"])], deliveries }))
        .waits,
    ).toBe(1);
    expect(
      (await run({ levels: [lvl(["alice"], 15)], deliveries })).waits,
    ).toBe(15);
  });

  test("starts the next pass early only when the people have no channel at all", async () => {
    const levels = [lvl(["alice"], 15)];
    expect(
      (
        await run({
          levels,
          repeatCount: 1,
          deliveries: { alice: [inApp, noChannel] },
        })
      ).waits,
    ).toBe(2);
    expect(
      (
        await run({
          levels,
          repeatCount: 1,
          deliveries: { alice: [inApp, phone({})] },
        })
      ).waits,
    ).toBe(15);
  });
});

describe("a problem that resolves while its page is on the way", () => {
  const twoLevels = { levels: [lvl(["alice"]), lvl(["bob"])], repeatCount: 0 };

  test("opens no page when it resolved while the schedule was read", async () => {
    const h = harness({ chain: twoLevels });
    h.state.problemOpen = false;
    const result = await open(h, { problemId: "p1", source: "problem" });
    expect(result).toEqual({ kind: "closed" });
    expect(h.store.pages.size).toBe(0);
    expect(h.notifications).toHaveLength(0);
  });

  test("ends a page instead of escalating it", async () => {
    const h = harness({ chain: twoLevels });
    await open(h, { problemId: "p1" });
    // The resolve event was handled before the page existed: none ends it.
    h.state.problemOpen = false;
    await h.advance({ minutes: 30 });
    expect(h.notifications.map((n) => n.userIds)).toEqual([["alice"]]);
    expect([...h.store.pages.values()][0]!.status).toBe("resolved");
  });
});

describe("a step whose phone calls all fail", () => {
  const levels = [lvl(["alice", "dave"], 15), lvl(["carol"], 15)];
  const inApp: PageDelivery = {
    strategyQualifiedId: "in-app",
    strategyLabel: "In app",
    success: true,
  };
  const ringing: PageDelivery = {
    strategyQualifiedId: VOICE_STRATEGY_QUALIFIED_ID,
    strategyLabel: "Phone call",
    success: true,
    pending: true,
  };
  const email = (more: Partial<PageDelivery>): PageDelivery => ({
    strategyQualifiedId: "smtp.smtp",
    strategyLabel: "Email",
    success: false,
    ...more,
  });

  const paged = async ({
    deliveries,
    chain = levels,
    repeatCount = 0,
  }: {
    deliveries: Record<string, PageDelivery[]>;
    chain?: typeof levels;
    repeatCount?: number;
  }) => {
    const h = harness({ chain: { levels: chain, repeatCount } });
    h.state.deliveries = deliveries;
    const result = await open(h);
    if (result.kind !== "opened") throw new Error("expected opened");
    return { h, pageId: result.pageId };
  };

  const callEnded = ({
    h,
    userId,
    status = "failed",
    answered,
    willRetry,
  }: {
    h: ReturnType<typeof harness>;
    userId: string;
    status?: string;
    answered?: boolean;
    willRetry?: boolean;
  }) => {
    const event = h.store.events.find(
      (entry) => entry.type === "notified" && entry.userId === userId,
    )!;
    return h.service.handleCallFinished({
      call: {
        notificationId: event.notificationId!,
        outcome: null,
        status,
        answered,
        willRetry,
        detail: "The call failed: trunk is down",
      },
    });
  };

  const who = (h: ReturnType<typeof harness>) =>
    h.notifications.map((sent) => sent.userIds.join(","));
  const phoneOnly = { alice: [inApp, ringing], dave: [inApp, ringing] };

  test("starts the next step at once when the last of them failed, and says so", async () => {
    const { h, pageId } = await paged({ deliveries: phoneOnly });
    expect(await callEnded({ h, userId: "alice" })).toBe("recorded");
    expect(who(h)).toEqual(["alice,dave"]);
    expect(await callEnded({ h, userId: "dave" })).toBe("escalated");
    // Delivered again, on this or another pod: nothing more happens.
    await callEnded({ h, userId: "dave" });
    expect(who(h)).toEqual(["alice,dave", "carol"]);
    expect(
      h.store.events
        .filter((entry) => entry.pageId === pageId && entry.type === "note")
        .map((entry) => entry.detail),
    ).toEqual([STARTED_EARLY_NOTE]);
  });

  test.each([
    ["rang unanswered", { status: "no_answer" }],
    ["was busy", { status: "busy" }],
    ["dropped after somebody picked up", { answered: true }],
    ["is tried again", { willRetry: true }],
  ])("waits when the call %s", async (_name, call) => {
    const { h } = await paged({ deliveries: phoneOnly });
    await callEnded({ h, userId: "alice" });
    await callEnded({ h, userId: "dave", ...call });
    expect(who(h)).toEqual(["alice,dave"]);
  });

  test.each([
    ["delivered", email({ success: true })],
    ["is still sending", email({ pending: true })],
  ])("waits when another channel %s", async (_name, other) => {
    const { h } = await paged({
      deliveries: { ...phoneOnly, dave: [inApp, ringing, other] },
    });
    await callEnded({ h, userId: "alice" });
    await callEnded({ h, userId: "dave" });
    expect(who(h)).toEqual(["alice,dave"]);
  });

  test("moves on when the other channels had already failed", async () => {
    const { h } = await paged({
      deliveries: { ...phoneOnly, dave: [inApp, email({})] },
    });
    await callEnded({ h, userId: "alice" });
    expect(who(h)).toEqual(["alice,dave", "carol"]);
  });

  test("keeps the time of the last step and of a repeat", async () => {
    for (const repeatCount of [0, 2]) {
      const { h } = await paged({
        deliveries: phoneOnly,
        chain: [lvl(["alice", "dave"], 15)],
        repeatCount,
      });
      await callEnded({ h, userId: "alice" });
      await callEnded({ h, userId: "dave" });
      expect(who(h)).toEqual(["alice,dave"]);
    }
  });

  test("catches a call that failed while the step was still being sent", async () => {
    const h = harness({ chain: { levels, repeatCount: 0 } });
    h.state.deliveries = phoneOnly;
    const deps = (h.service as never as { deps: PagingDeps }).deps;
    const send = deps.notifyUsers;
    let first = true;
    deps.notifyUsers = async (args) => {
      if (first) {
        first = false;
        await callEnded({ h, userId: "alice" });
        await callEnded({ h, userId: "dave" });
      }
      return send(args);
    };
    await open(h);
    expect(who(h)).toEqual(["alice,dave", "carol"]);
  });
});

describe("a policy that only alerts for some problems", () => {
  const critical = { minSeverity: "error", problemKindIds: null } as const;
  const warning = {
    severity: "warning",
    kindId: "healthcheck.check-failing",
  } as const;
  const chain = (): PagingChain => ({
    levels: [lvl(["alice"])],
    repeatCount: 0,
  });
  const open = (
    h: ReturnType<typeof harness>,
    onlyWhen: Parameters<PagingService["openPage"]>[0]["onlyWhen"],
    episode = 1,
  ) =>
    h.service.openPage({
      systemId: "sys-1",
      problemId: "p1",
      occurrence: { episode, since: new Date("2026-03-01T09:00:00Z") },
      source: "problem",
      requirePolicy: true,
      onlyWhen,
    });

  test("opens nothing and tells nobody for a problem below the minimum", async () => {
    const h = harness({ chain: chain(), alertFilter: critical });
    expect(await open(h, { ...warning, cause: "started" })).toEqual({
      kind: "filtered",
      decision: "below-severity",
      scheduleUserIds: ["carol"],
    });
    expect(h.store.pages.size).toBe(0);
    expect(h.notifications).toEqual([]);
  });

  test("opens when the problem rises to the minimum, once", async () => {
    const h = harness({ chain: chain(), alertFilter: critical });
    await open(h, { ...warning, cause: "started" });
    const risen = { ...warning, severity: "critical", cause: "rose" } as const;
    expect((await open(h, risen)).kind).toBe("opened");
    expect((await open(h, risen)).kind).toBe("existing");
    expect(h.store.pages.size).toBe(1);
  });

  test("keeps the open alert when the problem falls below the minimum", async () => {
    const h = harness({ chain: chain(), alertFilter: critical });
    await open(h, { ...warning, severity: "critical", cause: "started" });
    expect((await open(h, { ...warning, cause: "started" })).kind).toBe(
      "existing",
    );
    expect([...h.store.pages.values()].map((p) => p.status)).toEqual(["open"]);
  });

  test("does not alert again for a rise once a person handled this time", async () => {
    const h = harness({ chain: chain(), alertFilter: critical });
    const opened = await open(h, {
      ...warning,
      severity: "critical",
      cause: "started",
    });
    if (opened.kind !== "opened") throw new Error("not opened");
    await h.service.resolve({ pageId: opened.pageId });
    const again = await open(h, {
      ...warning,
      severity: "critical",
      cause: "rose",
    });
    expect(again).toEqual({ kind: "existing", pageId: opened.pageId });
  });

  test("never filters an alert raised by a person or an automation", async () => {
    for (const source of ["manual", "automation"] as const) {
      const h = harness({ chain: chain(), alertFilter: critical });
      const result = await h.service.openPage({
        systemId: "sys-1",
        problemId: "p1",
        severity: "warning",
        source,
        requirePolicy: false,
      });
      expect(result.kind).toBe("opened");
    }
  });
});
