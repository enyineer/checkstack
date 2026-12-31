/**
 * Integration test (real Postgres + real Redis / BullMQ) for paging: a page
 * opens, escalates across DELAYED queue jobs, and an acknowledgement stops it.
 *
 * What only a real backend proves: the partial unique index that keeps one
 * active page per system and problem, the status-guarded UPDATEs two pods race
 * on, the ordered `enterPosition`, the compare-and-set of the "on call changed"
 * baseline, and that a delayed BullMQ job re-reads the page when it fires.
 *
 * Timers are accelerated: a level's N minutes become N * 100 ms. Gated behind
 * CHECKSTACK_IT (the `integration` CI job provides Postgres and Redis).
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { VOICE_STRATEGY_QUALIFIED_ID } from "@checkstack/voice-backend-api";
import { Queue, Worker } from "bullmq";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { pageStepJobId } from "./jobs";
import { PageStore } from "./page-store";
import {
  PagingService,
  STARTED_EARLY_NOTE,
  type PagingDeps,
} from "./paging-service";
import * as schema from "./schema";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

function redisParts() {
  const url = new URL(
    process.env.CHECKSTACK_IT_REDIS_URL ?? "redis://localhost:6379",
  );
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password || undefined,
  };
}

/** 1 minute of policy time = 100 ms of test time. */
const MS_PER_MINUTE = 100;
/** A level's time that does not run out during a test (100 minutes). */
const NEVER = 60_000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(check: () => Promise<boolean>, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return;
    await wait(40);
  }
  throw new Error("condition not met in time");
}

describe.skipIf(!isIntegrationEnabled())(
  "paging (real Postgres and Redis)",
  () => {
    let testDb: TestDb<typeof schema>;
    let store: PageStore;
    const queueName = `it-oncall-page-${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;
    let queue: Queue;
    let worker: Worker;
    let service: PagingService;
    const sent: Array<{ userIds: string[]; key: string }> = [];
    const state = {
      levels: [
        {
          timeoutMinutes: 1,
          userIds: ["alice"],
          callFlowId: null as string | null,
        },
        {
          timeoutMinutes: 1,
          userIds: ["bob"],
          callFlowId: null as string | null,
        },
      ],
      repeatCount: 0,
      /** Whether people can only be reached by a phone call that is ringing. */
      phoneOnly: false,
    };
    /** A second engine over the same database, as another pod has. */
    let otherPod: PagingService;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      store = new PageStore(testDb.db);
      const connection = redisParts();
      queue = new Queue(queueName, { connection });
      const sentKeys = new Set<string>();
      const deps: PagingDeps = {
        store,
        resolveOnCall: async () => ({
          attached: true,
          policyId: "pol",
          scheduleId: "sch",
          unknownReason: null,
      alertFilter: null,
      scheduleUserIds: [],
          chain: { repeatCount: state.repeatCount, levels: state.levels },
        }),
        userNames: async ({ ids }) => new Map(ids.map((id) => [id, id])),
        systemName: async () => "Checkout",
        scheduleTimeZone: async () => null,
        owningTeam: async () => null,
        teamMembers: async () => [],
        notifyUsers: async (args) => {
          sent.push({ userIds: args.userIds, key: args.idempotencyKey });
          const fresh = args.userIds.filter(
            (u) => !sentKeys.has(`${u}|${args.idempotencyKey}`),
          );
          for (const u of fresh) sentKeys.add(`${u}|${args.idempotencyKey}`);
          return fresh.map((userId) => ({
            userId,
            notificationId: args.notificationIds?.[userId] ?? "",
            deliveries: [
              {
                strategyQualifiedId: "in-app",
                strategyLabel: "In app",
                success: true,
              },
              ...(state.phoneOnly
                ? [
                    {
                      strategyQualifiedId: VOICE_STRATEGY_QUALIFIED_ID,
                      strategyLabel: "Phone call",
                      success: true,
                      pending: true,
                    },
                  ]
                : []),
            ],
          }));
        },
        problemIsOpen: async () => true,
        setResponder: async () => {},
        mayOperatePages: async () => true,
        acknowledgeOnHome: async () => {},
        emit: async () => {},
        schedule: {
          step: async ({ pageId, kind, level, cycle, delaySeconds }) => {
            await queue.add(
              kind,
              { pageId, kind, level, cycle },
              {
                jobId: pageStepJobId({ pageId, kind, level, cycle }),
                // Only the policy's minutes are sped up. A notify step waits for
                // a live request, which takes real time.
                delay:
                  kind === "notify"
                    ? delaySeconds * 1000
                    : Math.round((delaySeconds / 60) * MS_PER_MINUTE),
                removeOnComplete: true,
              },
            );
          },
        },
        logger: { warn: () => {}, debug: () => {} },
      };
      service = new PagingService(deps);
      otherPod = new PagingService({
        ...deps,
        store: new PageStore(testDb.db),
      });
      worker = new Worker(
        queueName,
        async (job) => {
          const data = job.data as {
            pageId: string;
            kind: "notify" | "timeout";
            level: number;
            cycle: number;
          };
          if (data.kind === "notify") await service.runNotifyStep(data);
          else await service.runTimeoutStep(data);
        },
        { connection },
      );
      worker.on("error", () => {});
      worker.on("failed", () => {});
    });
    afterAll(async () => {
      await worker?.close();
      await queue?.obliterate({ force: true }).catch(() => {});
      await queue?.close();
      await testDb?.dispose();
    });
    beforeEach(async () => {
      // No timer of an earlier test, and none that runs out during this one,
      // however slow the machine: a test about timers sets its own.
      await queue.drain(true);
      // ... nor a step of it that still writes.
      await until(async () => (await queue.getActiveCount()) === 0);
      sent.length = 0;
      state.levels = [
        { timeoutMinutes: NEVER, userIds: ["alice"], callFlowId: null },
        { timeoutMinutes: NEVER, userIds: ["bob"], callFlowId: null },
      ];
      state.repeatCount = 0;
      state.phoneOnly = false;
      await testDb.pool.query(
        `TRUNCATE pages, page_events, schedule_on_call_state CASCADE`,
      );
    });

    const open = (extra: Record<string, unknown> = {}) =>
      service.openPage({
        systemId: "sys-1",
        source: "manual",
        requirePolicy: false,
        ...extra,
      });

    it("page -> escalate across a delayed job -> acknowledge stops everything", async () => {
      // Bob has all the time he needs: only the first level runs out here.
      state.levels = [
        { timeoutMinutes: 1, userIds: ["alice"], callFlowId: null },
        { timeoutMinutes: NEVER, userIds: ["bob"], callFlowId: null },
      ];
      const result = await open();
      if (result.kind !== "opened") throw new Error("expected opened");
      expect(sent[0]!.userIds).toEqual(["alice"]);

      // The delayed timeout job fires and escalates to level 2. The page moves
      // after the notification went out, so wait for the page.
      await until(
        async () =>
          (await store.getPage({ id: result.pageId }))?.currentLevel === 1,
      );
      expect(sent.map((s) => s.userIds)).toEqual([["alice"], ["bob"]]);
      const mid = await store.getPage({ id: result.pageId });
      expect(mid).toMatchObject({ status: "open", currentLevel: 1, cycle: 0 });

      // Somebody answers: the page is acknowledged and the pending job does nothing.
      expect(
        await service.acknowledge({
          pageId: result.pageId,
          userId: "bob",
          via: "notification",
        }),
      ).toBe("done");
      expect(
        await service.runTimeoutStep({
          pageId: result.pageId,
          level: 1,
          cycle: 0,
        }),
      ).toBe("noop");
      expect(sent).toHaveLength(2);
      const done = await store.getPage({ id: result.pageId });
      expect(done).toMatchObject({
        status: "acknowledged",
        acknowledgedByUserId: "bob",
        acknowledgedVia: "notification",
      });
      expect(done!.nextEscalationAt).toBeNull();
      const types = (await store.listEvents({ pageId: result.pageId })).map(
        (e) => e.type,
      );
      expect(types).toEqual(
        expect.arrayContaining([
          "opened",
          "notified",
          "escalated",
          "acknowledged",
        ]),
      );
    });

    it("nobody answers: every level and pass runs, then the page expires", async () => {
      state.levels = [
        { timeoutMinutes: 1, userIds: ["alice"], callFlowId: null },
        { timeoutMinutes: 1, userIds: ["bob"], callFlowId: null },
      ];
      state.repeatCount = 1;
      const result = await open();
      if (result.kind !== "opened") throw new Error("expected opened");
      await until(
        async () =>
          (await store.getPage({ id: result.pageId }))?.status === "expired",
      );
      expect(sent.map((s) => s.userIds.join())).toEqual([
        "alice",
        "bob",
        "alice",
        "bob",
      ]);
    });

    it("two concurrent requests for the same system and problem open exactly one page", async () => {
      const results = await Promise.all(
        Array.from({ length: 6 }, () => open({ problemId: "prob-1" })),
      );
      const created = results.filter((r) => r.kind === "opened");
      expect(created).toHaveLength(1);
      expect(
        new Set(results.map((r) => (r as { pageId: string }).pageId)).size,
      ).toBe(1);
      const { rows } = await testDb.pool.query(
        `SELECT count(*)::int AS n FROM pages`,
      );
      expect(rows[0].n).toBe(1);
      expect(sent).toHaveLength(1);
    });

    it("two concurrent acknowledgements: exactly one wins", async () => {
      const result = await open();
      if (result.kind !== "opened") throw new Error("expected opened");
      const answers = await Promise.all([
        service.acknowledge({
          pageId: result.pageId,
          userId: "alice",
          via: "ui",
        }),
        service.acknowledge({
          pageId: result.pageId,
          userId: "bob",
          via: "voice",
        }),
      ]);
      expect(answers.toSorted()).toEqual(["already", "done"]);
      const { rows } = await testDb.pool.query(
        `SELECT count(*)::int AS n FROM page_events WHERE type = 'acknowledged'`,
      );
      expect(rows[0].n).toBe(1);
    });

    it("enterPosition never moves a page backwards or onto a closed page", async () => {
      const { page } = await store.openPage({
        page: {
          id: crypto.randomUUID(),
          problemEpisode: null,
          openedAt: new Date(),
          handoffDueAt: null,
          systemId: "s",
          problemId: null,
          incidentId: null,
          title: "t",
          severity: null,
          source: "manual",
          policyId: null,
          scheduleId: null,
          openedByUserId: null,
        },
      });
      const at = new Date(Date.now() + 60_000);
      expect(
        await store.enterPosition({
          id: page.id,
          level: 1,
          cycle: 1,
          nextEscalationAt: at,
        }),
      ).toBeDefined();
      // (level 2, cycle 0) is BEFORE (level 1, cycle 1): ordered by cycle, then level.
      expect(
        await store.enterPosition({
          id: page.id,
          level: 2,
          cycle: 0,
          nextEscalationAt: at,
        }),
      ).toBeUndefined();
      // Only once: a retry of the step finds it done.
      expect(
        await store.enterPosition({
          id: page.id,
          level: 1,
          cycle: 1,
          nextEscalationAt: at,
        }),
      ).toBeUndefined();
      await store.resolve({ id: page.id, at: new Date() });
      expect(
        await store.enterPosition({
          id: page.id,
          level: 2,
          cycle: 1,
          nextEscalationAt: at,
        }),
      ).toBeUndefined();
    });

    const insert = async (
      extra: Partial<Parameters<PageStore["openPage"]>[0]["page"]> = {},
      change: Omit<Parameters<PageStore["openPage"]>[0], "page"> = {},
    ) =>
      store.openPage({
        ...change,
        page: {
          id: crypto.randomUUID(),
          systemId: "s",
          problemId: "p",
          problemEpisode: 1,
          incidentId: null,
          title: "t",
          severity: null,
          source: "problem",
          policyId: null,
          scheduleId: null,
          openedByUserId: null,
          openedAt: new Date(),
          handoffDueAt: null,
          ...extra,
        },
      });

    it("one page per time a problem starts, also after it ended", async () => {
      const first = await insert();
      await store.resolve({ id: first.page.id, at: new Date() });
      const again = await Promise.all([insert(), insert()]);
      expect(again.map((r) => [r.created, r.page.id])).toEqual([
        [false, first.page.id],
        [false, first.page.id],
      ]);
      const second = await Promise.all([
        insert({ problemEpisode: 2 }),
        insert({ problemEpisode: 2 }),
      ]);
      expect(second.filter((r) => r.created)).toHaveLength(1);
      expect(await store.pagesOfProblems({ problemIds: ["p"] })).toHaveLength(
        2,
      );
      expect(await store.activeProblemPages()).toHaveLength(1);
    });

    it("a change is undone when what announces it cannot be stored", async () => {
      const broken = async () => {
        throw new Error("no outbox");
      };
      await expect(insert({}, { onWritten: broken })).rejects.toThrow(
        "no outbox",
      );
      expect(await store.pagesOfProblems({ problemIds: ["p"] })).toEqual([]);
      const { page } = await insert();
      await expect(
        store.acknowledge({
          id: page.id,
          userId: "alice",
          via: "ui",
          at: new Date(),
          events: [{ type: "acknowledged" }],
          onWritten: broken,
        }),
      ).rejects.toThrow("no outbox");
      expect((await store.getPage({ id: page.id }))!.status).toBe("open");
      expect(await store.listEvents({ pageId: page.id })).toEqual([]);
    });

    it("the sweep sees an open page nobody was alerted for", async () => {
      const old = new Date(Date.now() - 120_000);
      const { page } = await insert({ openedAt: old });
      await insert({ problemId: "fresh" });
      const due = await store.duePages({
        now: new Date(),
        graceMs: 60_000,
        limit: 10,
      });
      expect(due.map((p) => p.id)).toEqual([page.id]);
    });

    it("lists the open pages that wait for their timer, the next due first", async () => {
      const at = (seconds: number) => new Date(Date.now() + seconds * 1000);
      const waiting = async (problemId: string, seconds: number) => {
        const { page } = await insert({ problemId });
        await testDb.pool.query(
          "update pages set next_escalation_at = $1 where id = $2",
          [at(seconds), page.id],
        );
        return page.id;
      };
      const later = await waiting("later", 600);
      const sooner = await waiting("sooner", 60);
      await insert({ problemId: "unsent" });
      const armed = await store.armedPages({ limit: 10 });
      expect(armed.map((p) => p.id)).toEqual([sooner, later]);
    });

    it("one worker at a time raises or closes the alert in the other tool", async () => {
      const now = new Date();
      const later = (seconds: number) =>
        new Date(now.getTime() + seconds * 1000);
      const { page } = await insert({ handoffDueAt: now });
      const { id } = page;
      const claims = await Promise.all(
        [120, 121, 122].map((s) =>
          store.claimHandoff({ id, dueBy: now, leaseUntil: later(s) }),
        ),
      );
      expect(claims.filter(Boolean)).toHaveLength(1);
      await store.setHandoffTarget({
        id,
        target: { providerId: "x.y", connectionId: null, secretName: "s" },
      });
      // Answered while it is being raised: closing it is due as soon as it is there.
      await store.acknowledge({ id, userId: "a", via: "ui", at: now });
      const raised = await store.finishRaise({
        id,
        externalAlertId: "ext",
        now: later(5),
      });
      expect(raised).toMatchObject({
        externalAlertId: "ext",
        handoffDueAt: later(5),
        handoffAttempts: 0,
        handoffTarget: { providerId: "x.y" },
      });
      expect(
        await store.dueHandoffs({ before: later(5), limit: 5 }),
      ).toHaveLength(1);

      const leaseUntil = later(200);
      await store.claimHandoff({ id, dueBy: later(6), leaseUntil });
      // A worker that lost its lease does not decide anything anymore.
      expect(
        await store.finishHandoff({ id, leaseUntil: later(1), closedAt: now }),
      ).toBeUndefined();
      // The pages of a deleted system stay until the other tool knows it.
      expect(
        await store.hideForDeletedSystem({ systemId: "s", at: now }),
      ).toHaveLength(1);
      expect(await store.listPages({ filter: "all", limit: 5 })).toEqual([]);
      expect(
        await store.purgeDeletedSystems({ giveUpBefore: later(-60) }),
      ).toBe(0);
      expect(
        await store.finishHandoff({ id, leaseUntil, closedAt: now }),
      ).toMatchObject({ handoffDueAt: null, externalClosedAt: now });
      expect(
        await store.purgeDeletedSystems({ giveUpBefore: later(-60) }),
      ).toBe(1);
      expect(await store.getPage({ id })).toBeUndefined();
    });

    it("closing is due when raising was given up, or never got an answer", async () => {
      const now = new Date();
      const target = { providerId: "x.y", connectionId: null, secretName: "s" };
      const { page } = await insert({ handoffDueAt: null });
      const { id } = page;
      await store.setHandoffTarget({ id, target });
      expect(
        await store.acknowledge({ id, userId: "a", via: "ui", at: now }),
      ).toMatchObject({ externalAlertId: null, handoffDueAt: now });
      // Too late to raise it again: what an earlier attempt left there is closed.
      expect(
        await store.finishRaise({ id, externalAlertId: null, now }),
      ).toMatchObject({ handoffDueAt: now });
    });

    it("a page that is still open after it was raised has nothing left to do", async () => {
      const now = new Date();
      const { page } = await insert({ handoffDueAt: now });
      expect(
        await store.finishRaise({ id: page.id, externalAlertId: "ext", now }),
      ).toMatchObject({ handoffDueAt: null });
      // Ending it makes closing due.
      expect(await store.expire({ id: page.id, at: now })).toMatchObject({
        handoffDueAt: now,
      });
    });

    it("a lost delayed job is recovered by the sweep", async () => {
      const result = await open();
      if (result.kind !== "opened") throw new Error("expected opened");
      await queue.drain(true); // Redis lost the delayed job
      await testDb.pool.query(
        `UPDATE pages SET next_escalation_at = now() - interval '5 minutes'`,
      );
      expect(await service.sweepOverdue({ graceMs: 30_000, limit: 10 })).toBe(
        1,
      );
      await until(async () => sent.length === 2);
      expect(sent[1]!.userIds).toEqual(["bob"]);
    });

    it("the on-call baseline is compare-and-set: one of N racers sees the change", async () => {
      expect(
        await store.advanceOnCallState({
          scheduleId: "sch",
          fingerprint: "a",
          userIds: ["a"],
          previous: undefined,
        }),
      ).toBe("first");
      const previous = (await store.getOnCallState({ scheduleId: "sch" }))!;
      const outcomes = await Promise.all(
        Array.from({ length: 5 }, () =>
          store.advanceOnCallState({
            scheduleId: "sch",
            fingerprint: "b",
            userIds: ["b"],
            previous,
          }),
        ),
      );
      expect(outcomes.filter((o) => o === "changed")).toHaveLength(1);
      expect(
        (await store.getOnCallState({ scheduleId: "sch" }))!.fingerprint,
      ).toBe("b");
    });

    it("deleting a user anonymizes, never deletes, the page history", async () => {
      const result = await open({ openedByUserId: "ghost" });
      if (result.kind !== "opened") throw new Error("expected opened");
      await service.acknowledge({
        pageId: result.pageId,
        userId: "ghost",
        via: "ui",
      });
      await store.forgetUser({ userId: "ghost" });
      const page = await store.getPage({ id: result.pageId });
      expect(page).toMatchObject({
        openedByUserId: null,
        acknowledgedByUserId: null,
        status: "acknowledged",
      });
      expect(
        (await store.listEvents({ pageId: result.pageId })).every(
          (e) => e.userId !== "ghost",
        ),
      ).toBe(true);
    });
    it("pageIdsNotifiedTo finds only the pages a user was paged on", async () => {
      const first = await open({ systemId: "sys-a" });
      const second = await open({ systemId: "sys-b" });
      if (first.kind !== "opened" || second.kind !== "opened")
        throw new Error("expected opened");
      const ids = [first.pageId, second.pageId];
      // alice is level 1 on both pages; bob only gets level 2 after the timeout.
      expect(
        await store.pageIdsNotifiedTo({ userId: "alice", pageIds: ids }),
      ).toEqual(new Set(ids));
      expect(
        await store.pageIdsNotifiedTo({ userId: "carol", pageIds: ids }),
      ).toEqual(new Set());
      expect(
        await store.pageIdsNotifiedTo({ userId: "alice", pageIds: [] }),
      ).toEqual(new Set());
    });

    it("an incident resolving resolves only its own active pages", async () => {
      const mine = await open({ systemId: "sys-a", incidentId: "inc-1" });
      const other = await open({ systemId: "sys-b", incidentId: "inc-2" });
      if (mine.kind !== "opened" || other.kind !== "opened")
        throw new Error("expected opened");
      expect(await service.resolveForIncident({ incidentId: "inc-1" })).toBe(1);
      expect(await store.getPage({ id: mine.pageId })).toMatchObject({
        status: "resolved",
      });
      expect(await store.getPage({ id: other.pageId })).toMatchObject({
        status: "open",
      });
      expect(await service.resolveForIncident({ incidentId: "inc-1" })).toBe(0);
    });

    it("simultaneous escalate presses escalate the page exactly once", async () => {
      state.levels = [
        { timeoutMinutes: 60, userIds: ["alice", "dave"], callFlowId: null },
        { timeoutMinutes: 60, userIds: ["bob"], callFlowId: null },
      ];
      const result = await open();
      if (result.kind !== "opened") throw new Error("expected opened");
      const events = await store.listEvents({ pageId: result.pageId });
      const notificationOf = (userId: string) =>
        events.find((e) => e.type === "notified" && e.userId === userId)!
          .notificationId!;

      const calls = ["alice", "dave", "alice", "dave"].map((userId) =>
        service.handleCallFinished({
          call: {
            notificationId: notificationOf(userId),
            outcome: "escalate",
          },
        }),
      );
      const outcomes = await Promise.all(calls);
      expect(outcomes.filter((o) => o === "escalated")).toHaveLength(1);
      expect(sent.map((x) => x.userIds)).toEqual([["alice", "dave"], ["bob"]]);
      expect(await store.getPage({ id: result.pageId })).toMatchObject({
        status: "open",
        currentLevel: 1,
      });
      const after = await store.listEvents({ pageId: result.pageId });
      expect(after.filter((e) => e.type === "escalate_requested")).toHaveLength(
        2,
      );
      expect(after.filter((e) => e.type === "escalated")).toHaveLength(1);
    });

    it("two pods hearing the last failed calls start the next step once", async () => {
      state.phoneOnly = true;
      state.levels = [
        { timeoutMinutes: NEVER, userIds: ["alice", "dave"], callFlowId: null },
        { timeoutMinutes: NEVER, userIds: ["bob"], callFlowId: null },
      ];
      const result = await open();
      if (result.kind !== "opened") throw new Error("expected opened");
      const events = await store.listEvents({ pageId: result.pageId });
      const failed = (pod: PagingService, userId: string) =>
        pod.handleCallFinished({
          call: {
            notificationId: events.find(
              (e) => e.type === "notified" && e.userId === userId,
            )!.notificationId!,
            outcome: null,
            status: "failed",
          },
        });

      await Promise.all([
        failed(service, "alice"),
        failed(otherPod, "dave"),
        failed(otherPod, "alice"),
        failed(service, "dave"),
      ]);

      expect(sent.map((x) => x.userIds)).toEqual([["alice", "dave"], ["bob"]]);
      const after = await store.listEvents({ pageId: result.pageId });
      expect(after.filter((e) => e.detail === STARTED_EARLY_NOTE)).toHaveLength(
        1,
      );
      expect(after.filter((e) => e.type === "escalated")).toHaveLength(1);
      expect(await store.getPage({ id: result.pageId })).toMatchObject({
        currentLevel: 1,
      });
    });

    it("claimEarlyEscalation is won once and not on a position the page left", async () => {
      state.levels = [
        { timeoutMinutes: 60, userIds: ["alice"], callFlowId: null },
        { timeoutMinutes: 60, userIds: ["bob"], callFlowId: null },
      ];
      const result = await open();
      if (result.kind !== "opened") throw new Error("expected opened");
      // The clocks of two pods are never the same.
      const now = new Date();
      const behind = new Date(now.getTime() - 5000);
      const claims = await Promise.all([
        store.claimEarlyEscalation({
          id: result.pageId,
          level: 0,
          cycle: 0,
          now,
        }),
        store.claimEarlyEscalation({
          id: result.pageId,
          level: 0,
          cycle: 0,
          now: behind,
        }),
        store.claimEarlyEscalation({
          id: result.pageId,
          level: 1,
          cycle: 0,
          now,
        }),
      ]);
      expect(claims.filter(Boolean)).toHaveLength(1);
      expect(
        await store.claimEarlyEscalation({
          id: result.pageId,
          level: 0,
          cycle: 0,
          now: behind,
        }),
      ).toBeUndefined();
    });
  },
);
