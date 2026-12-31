import { describe, expect, test } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import type { PagingChain } from "@checkstack/oncall-common";
import {
  createFixtureSyncProvider,
  FIXTURE_PLUGIN_ID,
} from "./fixtures/paging-sync-fixture";
import { FakePageStore } from "./page-store-fake";
import { PagingService, type ResolvedOnCall } from "./paging-service";
import {
  createLateBoundInbound,
  type PagingSyncInboundDeps,
} from "./paging-sync-inbound";
import { createPagingSyncProviderRegistry } from "./paging-sync-providers";
import { SYNC_EVENT_TYPES } from "./paging-sync-store";
import {
  PagingSyncService,
  SYNC_MAX_ATTEMPTS,
  SyncDeliveryError,
} from "./paging-sync-service";
import {
  asPagingSyncStore,
  FakePagingSyncStore,
} from "./paging-sync-store-fake";
import { pageSyncLinks } from "./paging-sync-views";

const PROVIDER = `${FIXTURE_PLUGIN_ID}.pager`;
const OTHER = "oncall-other-pager.pager";

/** The whole mirror pipeline over fakes: pages, outbox, queue, provider, inbound. */
function harness({
  chain = {
    levels: [
      { userIds: ["alice", "bob"], timeoutMinutes: 10, callFlowId: null },
    ],
    repeatCount: 0,
  },
  mapped = new Map<string, string>(),
}: { chain?: PagingChain; mapped?: Map<string, string> } = {}) {
  const pageStore = new FakePageStore();
  const syncFake = new FakePagingSyncStore();
  syncFake.pages = pageStore.pages;
  const syncStore = asPagingSyncStore(syncFake);
  const fixture = createFixtureSyncProvider();
  const other = createFixtureSyncProvider({ id: "pager", inbound: false });

  let inboundDeps: PagingSyncInboundDeps | undefined;
  const providers = createPagingSyncProviderRegistry({
    connections: {
      get: async ({ connectionId }) => ({
        id: connectionId,
        providerId: connectionId === "conn-other" ? OTHER : PROVIDER,
        name: "Prod",
        config: { baseUrl: "https://pager.test" },
      }),
      list: async () => [],
    },
    createInbound: ({ providerId }) =>
      createLateBoundInbound({ providerId, getDeps: () => inboundDeps }),
  });
  providers.register({
    owner: { pluginId: FIXTURE_PLUGIN_ID },
    provider: fixture.provider,
  });
  providers.register({
    owner: { pluginId: "oncall-other-pager" },
    provider: other.provider,
  });

  const jobs: Array<{ pageId: string; targetId: string; rowId: string }> = [];
  const logs: string[] = [];
  const clock = { now: Date.parse("2026-03-01T10:00:00Z") };
  const sync = new PagingSyncService({
    store: syncStore,
    providers,
    pageStore: pageStore as never,
    systemName: async () => "Checkout",
    userNames: async ({ ids }) =>
      new Map(ids.map((id) => [id, id.toUpperCase()])),
    pageUrl: ({ pageId }) => `https://checkstack.test/oncall/pages/${pageId}`,
    schedule: async ({ pageId, targetId, rowId }) => {
      jobs.push({ pageId, targetId, rowId });
    },
    logger: { warn: (m) => logs.push(m), error: (m) => logs.push(m) },
    now: () => new Date(clock.now),
  });

  const paging = new PagingService({
    store: pageStore as never,
    sync,
    resolveOnCall: async (): Promise<ResolvedOnCall> => ({
      attached: true,
      policyId: "pol",
      scheduleId: "sch",
      unknownReason: null,
      alertFilter: null,
      scheduleUserIds: [],
      chain,
    }),
    userNames: async ({ ids }) =>
      new Map(ids.map((id) => [id, id.toUpperCase()])),
    systemName: async () => "Checkout",
    scheduleTimeZone: async () => null,
    owningTeam: async () => null,
    teamMembers: async () => [],
    notifyUsers: async (args) =>
      args.userIds.map((userId) => ({
        userId,
        notificationId: args.notificationIds?.[userId] ?? "",
        deliveries: [
          {
            strategyQualifiedId: "in-app",
            strategyLabel: "In app",
            success: true,
          },
        ],
      })),
    problemIsOpen: async () => true,
    setResponder: async () => {},
    mayOperatePages: async () => true,
        acknowledgeOnHome: async () => {},
    emit: async () => {},
    schedule: { step: async () => {} },
    logger: { warn: () => {}, debug: () => {} },
    now: () => new Date(clock.now),
  });
  inboundDeps = {
    store: syncStore,
    pageStore: pageStore as never,
    paging: {
      acknowledge: (args) => paging.acknowledge(args),
      resolve: (args) => paging.resolve(args),
    },
    mapActor: async ({ actor }) =>
      mapped.get(actor.externalId ?? actor.email ?? "") ?? null,
  };

  const target = syncFake.addTarget({
    providerId: PROVIDER,
    name: "Prod pager",
    connectionRef: "conn-1",
    externalServiceId: "svc-1",
  });

  /** Run every queued delivery job once (a job that throws stays failed, like a retry later). */
  async function runJobs(): Promise<unknown[]> {
    const errors: unknown[] = [];
    while (jobs.length > 0) {
      const job = jobs.shift()!;
      try {
        await sync.drain({ pageId: job.pageId, targetId: job.targetId });
      } catch (error) {
        errors.push(error);
      }
    }
    return errors;
  }

  const open = async () => {
    const result = await paging.openPage({
      systemId: "sys-1",
      title: "Checkout is down",
      severity: "critical",
      source: "manual",
      openedByUserId: "operator",
      requirePolicy: false,
    });
    if (result.kind !== "opened") throw new Error("expected opened");
    return result.pageId;
  };

  return {
    paging,
    sync,
    pageStore,
    syncFake,
    providers,
    fixture,
    other,
    target,
    jobs,
    logs,
    clock,
    runJobs,
    open,
    pageEventTypes: (pageId: string) => pageStore.eventTypes({ pageId }),
  };
}

describe("mirroring the page lifecycle to a paging-sync provider", () => {
  test("a page opening reaches the provider with the page, the event, the service and an idempotency key", async () => {
    const h = harness();
    const pageId = await h.open();
    expect(h.jobs).toHaveLength(1);
    expect(await h.runJobs()).toEqual([]);

    expect(h.fixture.calls).toHaveLength(1);
    const call = h.fixture.calls[0]!;
    expect(call.config).toEqual({ baseUrl: "https://pager.test" });
    expect(call.event.type).toBe("opened");
    expect(call.link).toBeNull();
    expect(call.externalServiceId).toBe("svc-1");
    expect(call.page).toMatchObject({
      pageId,
      systemId: "sys-1",
      systemName: "Checkout",
      title: "Checkout is down",
      severity: "critical",
      source: "manual",
      status: "open",
      url: `https://checkstack.test/oncall/pages/${pageId}`,
    });
    expect(call.idempotencyKey).toMatch(/^page-sync:o\d+$/);

    // The link is durable and the timeline says where the page also lives.
    expect(h.syncFake.links).toEqual([
      expect.objectContaining({
        pageId,
        providerId: PROVIDER,
        externalId: "INC-1",
      }),
    ]);
    expect(h.pageStore.events.find((e) => e.type === "note")?.detail).toBe(
      "Also raised in Fixture pager (Prod pager)",
    );
  });

  test("acknowledging in Checkstack tells the provider who, with the link it created", async () => {
    const h = harness();
    const pageId = await h.open();
    await h.runJobs();
    expect(
      await h.paging.acknowledge({ pageId, userId: "alice", via: "ui" }),
    ).toBe("done");
    await h.runJobs();
    const ack = h.fixture.calls.at(-1)!;
    expect(ack.event).toMatchObject({
      type: "acknowledged",
      by: { userId: "alice", name: "ALICE" },
      via: "ui",
    });
    expect(ack.link).toEqual({
      externalId: "INC-1",
      url: "https://pager.test/incidents/INC-1",
    });
    expect(ack.page.status).toBe("acknowledged");
  });

  test("resolving, escalating and expiring are mirrored in order", async () => {
    const h = harness({
      chain: {
        levels: [
          { userIds: ["alice"], timeoutMinutes: 10, callFlowId: null },
          { userIds: ["bob"], timeoutMinutes: 10, callFlowId: null },
        ],
        repeatCount: 0,
      },
    });
    const pageId = await h.open();
    await h.paging.runNotifyStep({ pageId, level: 1, cycle: 0 });
    await h.paging.resolve({ pageId });
    await h.runJobs();
    expect(h.fixture.eventTypes()).toEqual(["opened", "escalated", "resolved"]);
    const escalated = h.fixture.calls[1]!.event;
    expect(escalated).toMatchObject({ type: "escalated", level: 1, cycle: 0 });

    const h2 = harness({
      chain: {
        levels: [{ userIds: ["alice"], timeoutMinutes: 10, callFlowId: null }],
        repeatCount: 0,
      },
    });
    const page2 = await h2.open();
    await h2.paging.runNotifyStep({ pageId: page2, level: 1, cycle: 0 });
    await h2.runJobs();
    expect(h2.fixture.eventTypes()).toEqual(["opened", "expired"]);
  });

  test("no enabled target means nothing is queued", async () => {
    const h = harness();
    h.target.enabled = false;
    await h.open();
    expect(h.jobs).toHaveLength(0);
    expect(h.syncFake.outbox).toHaveLength(0);
  });

  test("a target disabled before delivery is skipped, not delivered", async () => {
    const h = harness();
    await h.open();
    h.target.enabled = false;
    await h.runJobs();
    expect(h.fixture.calls).toHaveLength(0);
    expect(h.syncFake.outbox[0]?.status).toBe("skipped");
  });

  test("the page detail shows where the page lives and how delivery is going", async () => {
    const h = harness();
    const pageId = await h.open();
    const detail = () =>
      pageSyncLinks({
        store: asPagingSyncStore(h.syncFake),
        providers: h.providers,
        pageId,
      });
    expect(await detail()).toEqual([
      expect.objectContaining({
        targetName: "Prod pager",
        state: "pending",
        externalId: null,
      }),
    ]);
    await h.runJobs();
    expect(await detail()).toEqual([
      {
        targetId: h.target.id,
        targetName: "Prod pager",
        providerLabel: "Fixture pager",
        state: "synced",
        externalId: "INC-1",
        url: "https://pager.test/incidents/INC-1",
        lastError: null,
      },
    ]);
  });
});

describe("every lifecycle event type is mirrored (guard)", () => {
  test("each event type the store accepts reaches the provider as the matching event", async () => {
    const h = harness();
    const pageId = await h.open();
    await h.runJobs();
    h.fixture.calls.length = 0;
    for (const type of SYNC_EVENT_TYPES) {
      await asPagingSyncStore(h.syncFake).enqueue({
        pageId,
        type,
        payload: {
          at: new Date().toISOString(),
          level: 1,
          cycle: 0,
          userId: "alice",
          via: "ui",
        },
      });
    }
    await h.sync.drain({ pageId, targetId: h.target.id });
    expect(h.fixture.eventTypes()).toEqual([...SYNC_EVENT_TYPES]);
  });

  test("the paging engine records every one of them over a page's life", async () => {
    const h = harness({
      chain: {
        levels: [
          { userIds: ["alice"], timeoutMinutes: 10, callFlowId: null },
          { userIds: ["bob"], timeoutMinutes: 10, callFlowId: null },
        ],
        repeatCount: 0,
      },
    });
    // opened + escalated + acknowledged + resolved on one page, expired on another.
    const a = await h.open();
    await h.paging.runNotifyStep({ pageId: a, level: 1, cycle: 0 });
    await h.paging.acknowledge({ pageId: a, userId: "alice", via: "ui" });
    await h.paging.resolve({ pageId: a });
    const b = await h.paging.openPage({
      systemId: "sys-2",
      source: "manual",
      requirePolicy: false,
    });
    if (b.kind !== "opened") throw new Error("expected opened");
    await h.paging.runNotifyStep({ pageId: b.pageId, level: 2, cycle: 0 });
    const recorded = new Set(h.syncFake.outbox.map((row) => row.type));
    expect([...recorded].toSorted()).toEqual([...SYNC_EVENT_TYPES].toSorted());
  });
});

describe("a provider that throws", () => {
  test("is retried, the failure is recorded on the row and the page timeline, then it succeeds", async () => {
    const h = harness();
    const pageId = await h.open();
    h.fixture.script.failNext = 1;
    const errors = await h.runJobs();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(SyncDeliveryError);
    expect((errors[0] as Error).message).toContain("503");

    const row = h.syncFake.outbox[0]!;
    expect(row).toMatchObject({
      status: "pending",
      attempts: 1,
      leaseUntil: null,
    });
    expect(row.lastError).toContain("503");
    expect(h.pageStore.events.filter((e) => e.type === "sync_failed")).toEqual([
      expect.objectContaining({
        detail: expect.stringContaining("attempt 1 of 8"),
        channel: "Fixture pager",
      }),
    ]);
    expect(
      await pageSyncLinks({
        store: asPagingSyncStore(h.syncFake),
        providers: h.providers,
        pageId,
      }),
    ).toEqual([
      expect.objectContaining({
        state: "pending",
        lastError: expect.stringContaining("503"),
      }),
    ]);

    // The queue retries (here: the sweep re-enqueues, or the job runs again).
    await h.sync.drain({ pageId, targetId: h.target.id });
    expect(h.syncFake.outbox[0]).toMatchObject({
      status: "delivered",
      attempts: 2,
      lastError: null,
    });
    expect(h.syncFake.links).toHaveLength(1);
  });

  test("a later event never overtakes an earlier one that is still failing", async () => {
    const h = harness();
    const pageId = await h.open();
    h.fixture.script.failNext = 2;
    await h.paging.acknowledge({ pageId, userId: "alice", via: "ui" });
    // Two jobs are queued (opened, acknowledged); both keep retrying `opened`.
    const errors = await h.runJobs();
    expect(errors).toHaveLength(2);
    // Only the failing `opened` was attempted; `acknowledged` waits behind it.
    expect(h.fixture.eventTypes()).toEqual(["opened", "opened"]);
    await h.sync.drain({ pageId, targetId: h.target.id });
    expect(h.fixture.eventTypes()).toEqual([
      "opened",
      "opened",
      "opened",
      "acknowledged",
    ]);
    expect(h.fixture.calls.at(-1)?.link?.externalId).toBe("INC-1");
  });

  test(`gives up after ${SYNC_MAX_ATTEMPTS} attempts, says so on the timeline and still delivers what follows`, async () => {
    const h = harness();
    const pageId = await h.open();
    await h.paging.resolve({ pageId });
    h.fixture.script.failNext = SYNC_MAX_ATTEMPTS;
    for (let attempt = 1; attempt < SYNC_MAX_ATTEMPTS; attempt += 1) {
      await expect(
        h.sync.drain({ pageId, targetId: h.target.id }),
      ).rejects.toBeInstanceOf(SyncDeliveryError);
    }
    // The last attempt is final: it returns instead of throwing, and moves on.
    const result = await h.sync.drain({ pageId, targetId: h.target.id });
    expect(result).toEqual({ delivered: 1, failed: 1 });
    expect(h.syncFake.outbox.map((r) => r.status)).toEqual([
      "failed",
      "delivered",
    ]);
    const failures = h.pageStore.events.filter((e) => e.type === "sync_failed");
    expect(failures).toHaveLength(SYNC_MAX_ATTEMPTS);
    expect(failures.at(-1)?.detail).toContain("giving up");
    expect(h.logs.join("\n")).toContain("gave up");
    expect(
      await pageSyncLinks({
        store: asPagingSyncStore(h.syncFake),
        providers: h.providers,
        pageId,
      }),
    ).toEqual([expect.objectContaining({ state: "failed" })]);
  });

  test("a row another worker holds is left alone (cluster-safe lease)", async () => {
    const h = harness();
    const pageId = await h.open();
    const row = h.syncFake.outbox[0]!;
    await asPagingSyncStore(h.syncFake).claim({
      id: row.id,
      now: new Date(h.clock.now),
      leaseMs: 60_000,
    });
    expect(await h.sync.drain({ pageId, targetId: h.target.id })).toEqual({
      delivered: 0,
      failed: 0,
    });
    expect(h.fixture.calls).toHaveLength(0);
    // A crashed worker's lease expires and the row is delivered by the next job.
    h.clock.now += 3 * 60_000;
    expect(await h.sync.drain({ pageId, targetId: h.target.id })).toEqual({
      delivered: 1,
      failed: 0,
    });
  });

  test("the sweep re-enqueues a delivery whose queue job was lost", async () => {
    const h = harness();
    await h.open();
    h.jobs.length = 0; // the queue lost the job
    expect(await h.sync.sweep({ limit: 10 })).toBe(0); // too fresh
    h.clock.now += 5 * 60_000;
    h.syncFake.outbox[0]!.createdAt = new Date(h.clock.now - 5 * 60_000);
    expect(await h.sync.sweep({ limit: 10 })).toBe(1);
    expect(h.jobs).toHaveLength(1);
    expect(await h.runJobs()).toEqual([]);
    expect(h.fixture.calls).toHaveLength(1);
  });

  test("a change that cannot be recorded for the other tools does not happen either", async () => {
    const h = harness();
    const pageId = await h.open();
    const broken = asPagingSyncStore(h.syncFake);
    const enqueue = broken.enqueue.bind(broken);
    broken.enqueue = async () => {
      throw new Error("database is down");
    };
    await expect(h.paging.resolve({ pageId })).rejects.toThrow(
      "database is down",
    );
    expect(h.pageStore.pages.get(pageId)!.status).toBe("open");
    expect(h.pageEventTypes(pageId)).not.toContain("resolved");
    // The caller tries again, and both happen.
    broken.enqueue = enqueue;
    expect(await h.paging.resolve({ pageId })).toBe("done");
    await h.runJobs();
    expect(h.fixture.calls.map((c) => c.event.type)).toContain("resolved");
  });
});

describe("the external system answering back", () => {
  test("an external acknowledge acknowledges the page once, credits the mapped person and is not echoed back", async () => {
    const h = harness({ mapped: new Map([["pd-user-7", "bob"]]) });
    const pageId = await h.open();
    await h.runJobs();
    const before = h.fixture.calls.length;

    expect(
      await h.fixture.inbound.acknowledge({
        externalId: "INC-1",
        actor: { externalId: "pd-user-7", name: "Bob P" },
      }),
    ).toEqual({ status: "applied" });
    const page = h.pageStore.pages.get(pageId)!;
    expect(page).toMatchObject({
      status: "acknowledged",
      acknowledgedByUserId: "bob",
      acknowledgedVia: "external",
    });
    await h.runJobs();
    // The source of the change is not told about it again.
    expect(h.fixture.calls).toHaveLength(before);
    expect(
      h.syncFake.outbox.filter((r) => r.type === "acknowledged"),
    ).toHaveLength(0);

    // At-least-once webhooks: the repeat changes nothing.
    expect(
      await h.fixture.inbound.acknowledge({ externalId: "INC-1" }),
    ).toEqual({
      status: "already-applied",
    });
    expect(
      h.pageStore.eventTypes({ pageId }).filter((t) => t === "acknowledged"),
    ).toHaveLength(1);
  });

  test("a repeated webhook for a page that already moved on leaves no note and credits nobody", async () => {
    const h = harness();
    const pageId = await h.open();
    await h.runJobs();
    await h.paging.acknowledge({ pageId, userId: "alice", via: "ui" });
    const notes = () =>
      h.pageStore.events.filter((e) => e.type === "note").length;
    const before = notes();
    expect(
      await h.fixture.inbound.acknowledge({
        externalId: "INC-1",
        actor: { externalId: "ghost" },
      }),
    ).toEqual({ status: "already-applied" });
    expect(notes()).toBe(before);
    expect(h.pageStore.pages.get(pageId)?.acknowledgedByUserId).toBe("alice");
  });

  test("an unmapped external person is credited to the first person paged at the current level", async () => {
    const h = harness();
    const pageId = await h.open();
    await h.runJobs();
    await h.fixture.inbound.acknowledge({
      externalId: "INC-1",
      actor: { externalId: "stranger", email: "x@example.test" },
    });
    expect(h.pageStore.pages.get(pageId)?.acknowledgedByUserId).toBe("alice");
  });

  test("an external resolve resolves the page, and the other targets are told, but not the source", async () => {
    const h = harness();
    const second = h.syncFake.addTarget({
      providerId: OTHER,
      name: "Other pager",
      connectionRef: "conn-other",
    });
    const pageId = await h.open();
    await h.runJobs();
    expect(await h.fixture.inbound.resolve({ externalId: "INC-1" })).toEqual({
      status: "applied",
    });
    expect(h.pageStore.pages.get(pageId)?.status).toBe("resolved");
    await h.runJobs();
    expect(h.fixture.eventTypes()).toEqual(["opened"]);
    expect(h.other.eventTypes()).toEqual(["opened", "resolved"]);
    expect(second.providerId).toBe(OTHER);
    // A repeat of the webhook, and a callback after the page ended:
    expect(await h.fixture.inbound.resolve({ externalId: "INC-1" })).toEqual({
      status: "already-applied",
    });
    expect(
      await h.fixture.inbound.acknowledge({ externalId: "INC-1" }),
    ).toEqual({
      status: "page-closed",
    });
  });

  test("an id nobody synced answers unknown-link, never an error", async () => {
    const h = harness();
    await h.open();
    expect(
      await h.fixture.inbound.acknowledge({ externalId: "INC-404" }),
    ).toEqual({
      status: "unknown-link",
    });
  });

  test("a provider only reaches the pages synced through itself", async () => {
    const h = harness({
      chain: {
        levels: [{ userIds: ["alice"], timeoutMinutes: 10, callFlowId: null }],
        repeatCount: 0,
      },
    });
    h.syncFake.addTarget({
      providerId: OTHER,
      name: "Other",
      connectionRef: "conn-other",
    });
    // Page 1 goes to both providers (INC-1 each). Page 2 only to the OTHER one: INC-2.
    await h.open();
    await h.runJobs();
    h.target.enabled = false;
    const second = await h.paging.openPage({
      systemId: "sys-2",
      source: "manual",
      requirePolicy: false,
    });
    if (second.kind !== "opened") throw new Error("expected opened");
    await h.runJobs();
    expect(
      h.syncFake.links.find(
        (l) => l.providerId === OTHER && l.externalId === "INC-2",
      ),
    ).toBeDefined();
    // The fixture provider cannot acknowledge the page that only the other provider owns.
    expect(
      await h.fixture.inbound.acknowledge({ externalId: "INC-2" }),
    ).toEqual({
      status: "unknown-link",
    });
    expect(h.pageStore.pages.get(second.pageId)?.status).toBe("open");
  });

  test("openLinks lists the links of open and acknowledged pages for a polling provider", async () => {
    const h = harness();
    const pageId = await h.open();
    await h.runJobs();
    expect(await h.fixture.inbound.openLinks({ limit: 10 })).toEqual([
      { externalId: "INC-1", connectionId: "conn-1" },
    ]);
    await h.paging.resolve({ pageId });
    expect(await h.fixture.inbound.openLinks({ limit: 10 })).toEqual([]);
  });

  test("callbacks before on-call is ready fail loudly instead of being lost", async () => {
    const early = createLateBoundInbound({
      providerId: PROVIDER,
      getDeps: () => undefined,
    });
    await expect(early.acknowledge({ externalId: "INC-1" })).rejects.toThrow(
      /not ready yet/,
    );
  });
});

describe("uninstalling the provider's plugin", () => {
  test("removes the provider; its waiting deliveries then fail visibly instead of vanishing", async () => {
    const h = harness();
    const pageId = await h.open();
    // The process roster also holds the registries of earlier tests; ours is among them.
    expect(
      unregisterAllRegistriesByOwner({ pluginId: FIXTURE_PLUGIN_ID }),
    ).toContainEqual(
      expect.objectContaining({
        registry: "oncall.pagingSyncProvider",
        ids: [PROVIDER],
      }),
    );
    expect(h.providers.get(PROVIDER)).toBeUndefined();
    expect(h.providers.ids()).toEqual([OTHER]);
    const errors = await h.runJobs();
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toContain("not installed");
    expect(h.pageStore.eventTypes({ pageId })).toContain("sync_failed");
  });
});
