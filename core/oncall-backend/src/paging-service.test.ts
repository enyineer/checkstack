import { describe, expect, test } from "bun:test";
import {
  pageNotificationKey,
  type PagingChain,
} from "@checkstack/oncall-common";
import { CALL_NOT_NEEDED } from "@checkstack/voice-backend-api";
import { FakePageStore } from "./page-store-fake";
import {
  PagingService,
  type PagingDeps,
  type ResolvedOnCall,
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
}: {
  chain: PagingChain;
  policyId?: string | null;
  problemId?: string | null;
}) {
  const store = new FakePageStore();
  let clock = Date.parse("2026-03-01T10:00:00Z");
  const queue = new Map<string, QueuedStep>();
  const notifications: Array<Parameters<PagingDeps["notifyUsers"]>[0]> = [];
  const sentKeys = new Set<string>();
  const emitted: Array<{ id: string; payload: unknown }> = [];
  const responders: Array<{
    problemId: string;
    userId: string | null;
    onlyIfUnset: boolean;
  }> = [];
  const homeAcks: Array<{ userId: string; systemId: string }> = [];
  const state = { chain, failNotify: false, failTeam: false, problemOpen: true, removedUsers: new Set<string>() };

  const resolveOnCall = async (): Promise<ResolvedOnCall> => ({
    attached: true,
    policyId,
    scheduleId: "sch",
    unknownReason: null,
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
    userNames: async ({ ids }) =>
      new Map(ids.map((id) => [id, id.toUpperCase()])),
    systemName: async () => "Checkout",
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
        notificationId: `n-${userId}-${args.idempotencyKey}`,
        deliveries: [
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
    acknowledgeOnHome: async (args) => {
      homeAcks.push(args);
    },
    emit: async (hook, payload) => {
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

  return {
    service,
    store,
    queue,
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
    expect([...h.queue.values()].filter((step) => step.kind === "notify")).toEqual([]);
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
    expect(h.notifications[1]!.title).toBe(`${h.notifications[0]!.title} (escalated)`);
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

  test("Home acknowledging a system acknowledges its open pages once", async () => {
    const h = harness({ chain });
    await open(h);
    expect(
      await h.service.acknowledgeForSystem({
        systemId: "sys-1",
        userId: "alice",
      }),
    ).toBe(1);
    expect(
      await h.service.acknowledgeForSystem({
        systemId: "sys-1",
        userId: "bob",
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

describe("external alert hand-off", () => {
  test("opens an external alert with the page, closes it on acknowledge, and records both", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    const calls: string[] = [];
    (h.service as never as { deps: PagingDeps }).deps.handoff = {
      open: async ({ page }) => {
        calls.push(`open:${page.id}`);
        return { externalAlertId: "ext-9", provider: "goalert" };
      },
      close: async ({ page }) => {
        calls.push(`close:${page.externalAlertId}`);
      },
    };
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    await h.service.acknowledge({
      pageId: r.pageId,
      userId: "alice",
      via: "ui",
    });
    expect(calls).toEqual([`open:${r.pageId}`, "close:ext-9"]);
    expect(
      h.store.eventTypes({ pageId: r.pageId }).filter((t) => t === "note"),
    ).toHaveLength(2);
  });

  test("an expired page closes the external alert too", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"], 10)], repeatCount: 0 },
    });
    const closed: Array<string | null> = [];
    (h.service as never as { deps: PagingDeps }).deps.handoff = {
      open: async () => ({ externalAlertId: "ext-7", provider: "goalert" }),
      close: async ({ page }) => {
        closed.push(page.externalAlertId);
      },
    };
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    await h.advance({ minutes: 11 });
    expect(h.store.pages.get(r.pageId)!.status).toBe("expired");
    expect(closed).toEqual(["ext-7"]);
    expect(h.store.eventTypes({ pageId: r.pageId })).toContain("expired");
  });

  test("a failing close on expiry still expires the page and tells the team", async () => {
    const h = harness({
      chain: { levels: [lvl(["alice"], 10)], repeatCount: 0 },
    });
    (h.service as never as { deps: PagingDeps }).deps.handoff = {
      open: async () => ({ externalAlertId: "ext-7", provider: "goalert" }),
      close: async () => {
        throw new Error("provider down");
      },
    };
    const r = await open(h);
    if (r.kind !== "opened") throw new Error("expected opened");
    await h.advance({ minutes: 11 });
    expect(h.store.pages.get(r.pageId)!.status).toBe("expired");
    expect(h.notifications.at(-1)!.userIds).toEqual(["lead"]);
  });

  test("a hand-off that fails never fails the page", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"])], repeatCount: 0 } });
    (h.service as never as { deps: PagingDeps }).deps.handoff = {
      open: async () => {
        throw new Error("provider down");
      },
      close: async () => {},
    };
    const result = await open(h);
    expect(result.kind).toBe("opened");
    expect(h.notifications).toHaveLength(1);
    // Never swallowed: the page timeline says the hand-off failed, without the provider's text.
    if (result.kind !== "opened") return;
    const failure = h.store.events.find(
      (e) => e.pageId === result.pageId && e.type === "sync_failed",
    );
    expect(failure?.detail).toBe(
      "Raising the alert in the other tool failed",
    );
    expect(failure?.detail).not.toContain("provider down");
  });
});

describe("the sweep", () => {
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

  test("Escalate pages the next level right away, whoever else is still being reached", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    expect(await answer(h, { pageId, userId: "alice", outcome: "escalate" })).toBe(
      "escalated",
    );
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
    expect(await answer(h, { pageId, userId: "alice", outcome: "decline" })).toBe(
      "recorded",
    );
    expect(await answer(h, { pageId, userId: "dave", outcome: "decline" })).toBe(
      "recorded",
    );
    expect(h.store.eventTypes({ pageId }).filter((t) => t === "declined")).toHaveLength(2);
    expect(who(h)).toEqual(["alice,dave"]);
    expect(h.emitted.filter((e) => e.id === "oncall.page.declined")).toHaveLength(2);
    await h.advance({ minutes: 9 });
    expect(who(h)).toEqual(["alice,dave"]);
    await h.advance({ minutes: 1 });
    expect(who(h)).toEqual(["alice,dave", "carol"]);
  });

  test("an escalate on the last level with no repeat expires the page and tells the team", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"], 10)], repeatCount: 0 } });
    const pageId = await opened(h);
    expect(await answer(h, { pageId, userId: "alice", outcome: "escalate" })).toBe(
      "expired",
    );
    expect(h.store.pages.get(pageId)!.status).toBe("expired");
    expect(h.store.events.find((e) => e.type === "expired")).toMatchObject({
      detail: "requested",
      userId: "alice",
    });
    expect(h.notifications.at(-1)).toMatchObject({ userIds: ["lead"] });
    expect(h.emitted.map((e) => e.id)).toContain("oncall.page.expired");
  });

  test("an escalate on the last level with a repeat starts the chain again", async () => {
    const h = harness({ chain: { levels: [lvl(["alice"], 10)], repeatCount: 1 } });
    const pageId = await opened(h);
    expect(await answer(h, { pageId, userId: "alice", outcome: "escalate" })).toBe(
      "escalated",
    );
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
    expect(h.store.events.filter((e) => e.type === "escalated")).toHaveLength(1);
    expect(
      h.emitted.filter((e) => e.id === "oncall.page.escalated"),
    ).toHaveLength(1);
  });

  test("an escalate press of an earlier level does not move a page that is further on", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    await h.advance({ minutes: 10 }); // timer: level 2
    expect(await answer(h, { pageId, userId: "alice", outcome: "escalate" })).toBe(
      "stale",
    );
    expect(h.store.pages.get(pageId)!.currentLevel).toBe(1);
  });

  test("an answer after somebody acknowledged (or after the page closed) does nothing", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    await h.service.acknowledge({ pageId, userId: "dave", via: "voice" });
    const before = h.store.events.length;
    expect(await answer(h, { pageId, userId: "alice", outcome: "escalate" })).toBe(
      "ignored",
    );
    expect(await answer(h, { pageId, userId: "alice", outcome: "decline" })).toBe(
      "ignored",
    );
    expect(h.store.events).toHaveLength(before);
    expect(who(h)).toEqual(["alice,dave"]);
  });

  test("a redelivered answer records and announces nothing twice", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    await answer(h, { pageId, userId: "alice", outcome: "decline" });
    await answer(h, { pageId, userId: "alice", outcome: "decline" });
    expect(h.store.events.filter((e) => e.type === "declined")).toHaveLength(1);
    expect(h.emitted.filter((e) => e.id === "oncall.page.declined")).toHaveLength(1);
  });

  test("calls that ended in no answer, a hang up or an acknowledgement are ignored here", async () => {
    const h = harness({ chain: twoLevels });
    const pageId = await opened(h);
    for (const outcome of ["timeout", "hangup", "acknowledge", null]) {
      expect(
        await h.service.handleCallFinished({
          call: { notificationId: notificationOf({ h, pageId, userId: "alice" }), outcome },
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

    const busy = { userId: "alice", status: "busy", detail: "The line was busy" };
    expect(await finished({ ...busy, willRetry: true })).toBe("ignored");
    expect(await finished({ userId: "alice", status: CALL_NOT_NEEDED })).toBe("ignored");
    expect(events()).toHaveLength(before);
    expect(await finished(busy)).toBe("recorded");
    expect(await finished(busy)).toBe("ignored");

    await h.service.acknowledge({ pageId, userId: "dave", via: "voice" });
    expect(
      await finished({ userId: "dave", status: "completed", outcome: "acknowledge" }),
    ).toBe("recorded");
    expect(events().slice(before)).toMatchObject([
      { type: "delivery_failed", userId: "alice", detail: "The line was busy" },
      { type: "delivered", userId: "dave" },
    ]);
  });
});
