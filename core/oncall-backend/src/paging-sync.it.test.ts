/**
 * Integration test (real Postgres) for the page sync outbox.
 *
 * What only a real database proves: the lease claim two pods race on (exactly
 * one wins, a crashed worker's lease expires), the strict per-page order, the
 * unique link per page and target, the cascade when a target or page goes, and
 * the full pipeline (opened -> provider -> link -> acknowledged) over the real
 * `PageStore` and `PagingSyncStore`.
 *
 * Gated behind CHECKSTACK_IT=1 like every `*.it.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { PageStore } from "./page-store";
import {
  createFixtureSyncProvider,
  FIXTURE_PLUGIN_ID,
} from "./fixtures/paging-sync-fixture";
import {
  createLateBoundInbound,
  type PagingSyncInboundDeps,
} from "./paging-sync-inbound";
import { createPagingSyncProviderRegistry } from "./paging-sync-providers";
import { PagingSyncService, SYNC_LEASE_MS } from "./paging-sync-service";
import { PagingSyncStore } from "./paging-sync-store";
import * as schema from "./schema";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const PROVIDER = `${FIXTURE_PLUGIN_ID}.pager`;

describe.skipIf(!isIntegrationEnabled())(
  "page sync outbox (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let store: PagingSyncStore;
    let pages: PageStore;
    const now = () => new Date();

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      store = new PagingSyncStore(testDb.db);
      pages = new PageStore(testDb.db);
    });
    afterAll(async () => {
      await testDb?.dispose();
    });

    const newPage = async () => {
      const { page } = await pages.openPage({
        page: {
          id: crypto.randomUUID(),
          problemEpisode: null,
          openedAt: now(),
          handoffDueAt: null,
          systemId: `sys-${crypto.randomUUID()}`,
          problemId: null,
          incidentId: null,
          title: "Checkout is down",
          severity: "critical",
          source: "manual",
          policyId: null,
          scheduleId: null,
          openedByUserId: null,
        },
      });
      return page;
    };
    const newTarget = (name: string, providerId = PROVIDER) =>
      store.createTarget({
        name,
        providerId,
        connectionRef: "conn-1",
        externalServiceId: null,
        enabled: true,
      });

    it("queues one row per enabled target, never for the provider the event came from", async () => {
      const page = await newPage();
      const a = await newTarget(`a-${crypto.randomUUID()}`);
      const b = await newTarget(
        `b-${crypto.randomUUID()}`,
        "oncall-other.other",
      );
      const off = await newTarget(`off-${crypto.randomUUID()}`);
      await store.updateTarget({ id: off.id, patch: { enabled: false } });

      const all = await store.enqueue({
        pageId: page.id,
        type: "opened",
        payload: { at: now().toISOString() },
      });
      expect(all.map((r) => r.targetId).toSorted()).toEqual(
        [a.id, b.id].toSorted(),
      );
      const echo = await store.enqueue({
        pageId: page.id,
        type: "acknowledged",
        payload: { at: now().toISOString() },
        exceptProviderId: PROVIDER,
      });
      expect(echo.map((r) => r.targetId)).toEqual([b.id]);
    });

    it("delivers in order, and exactly one of two racing workers wins a claim", async () => {
      const page = await newPage();
      const target = await newTarget(`race-${crypto.randomUUID()}`);
      await store.enqueue({
        pageId: page.id,
        type: "opened",
        payload: { at: now().toISOString() },
      });
      await store.enqueue({
        pageId: page.id,
        type: "resolved",
        payload: { at: now().toISOString() },
      });
      const first = await store.nextPending({
        pageId: page.id,
        targetId: target.id,
      });
      expect(first?.type).toBe("opened");

      const claims = await Promise.all([
        store.claim({ id: first!.id, now: now(), leaseMs: SYNC_LEASE_MS }),
        store.claim({ id: first!.id, now: now(), leaseMs: SYNC_LEASE_MS }),
        store.claim({ id: first!.id, now: now(), leaseMs: SYNC_LEASE_MS }),
      ]);
      expect(claims.filter((claim) => claim !== undefined)).toHaveLength(1);
      expect(claims.find((claim) => claim)?.attempts).toBe(1);

      // A crashed worker: after the lease the same row is claimable again (attempt 2).
      const later = new Date(Date.now() + SYNC_LEASE_MS + 1000);
      const reclaimed = await store.claim({
        id: first!.id,
        now: later,
        leaseMs: SYNC_LEASE_MS,
      });
      expect(reclaimed?.attempts).toBe(2);

      await store.markDelivered({ id: first!.id, at: now() });
      const second = await store.nextPending({
        pageId: page.id,
        targetId: target.id,
      });
      expect(second?.type).toBe("resolved");
      // A delivered row can no longer be claimed.
      expect(
        await store.claim({ id: first!.id, now: later, leaseMs: 1000 }),
      ).toBeUndefined();
    });

    it("one link per page and target (saving again updates it) and inbound lookup by external id", async () => {
      const page = await newPage();
      const target = await newTarget(`link-${crypto.randomUUID()}`);
      await store.saveLink({
        pageId: page.id,
        target,
        externalId: "INC-9",
        externalUrl: null,
      });
      await store.saveLink({
        pageId: page.id,
        target,
        externalId: "INC-9",
        externalUrl: "https://p.test/9",
      });
      expect(
        await store.getLink({ pageId: page.id, targetId: target.id }),
      ).toMatchObject({
        externalId: "INC-9",
        externalUrl: "https://p.test/9",
      });
      const found = await store.linksByExternalId({
        providerId: PROVIDER,
        externalId: "INC-9",
      });
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({
        pageId: page.id,
        connectionRef: "conn-1",
      });
      expect(
        await store.linksByExternalId({
          providerId: "other.other",
          externalId: "INC-9",
        }),
      ).toEqual([]);
      expect(
        (await store.openLinks({ providerId: PROVIDER, limit: 100 })).map(
          (l) => l.externalId,
        ),
      ).toContain("INC-9");
      await pages.resolve({ id: page.id, at: now() });
      expect(
        (await store.openLinks({ providerId: PROVIDER, limit: 100 })).map(
          (l) => l.externalId,
        ),
      ).not.toContain("INC-9");
    });

    it("deleting a target takes its waiting rows and links; deleting a page takes both too", async () => {
      const page = await newPage();
      const target = await newTarget(`cascade-${crypto.randomUUID()}`);
      await store.enqueue({
        pageId: page.id,
        type: "opened",
        payload: { at: now().toISOString() },
      });
      await store.saveLink({
        pageId: page.id,
        target,
        externalId: "INC-C",
        externalUrl: null,
      });
      expect(await store.deleteTarget({ id: target.id })).toBe(true);
      expect(
        await store.nextPending({ pageId: page.id, targetId: target.id }),
      ).toBeUndefined();
      expect(
        await store.getLink({ pageId: page.id, targetId: target.id }),
      ).toBeUndefined();

      const other = await newTarget(`cascade2-${crypto.randomUUID()}`);
      await store.enqueue({
        pageId: page.id,
        type: "opened",
        payload: { at: now().toISOString() },
      });
      await pages.hideForDeletedSystem({ systemId: page.systemId, at: now() });
      await pages.purgeDeletedSystems({ giveUpBefore: now() });
      expect(
        await store.nextPending({ pageId: page.id, targetId: other.id }),
      ).toBeUndefined();
    });

    it("a duplicate target name is refused by the unique index", async () => {
      const name = `dup-${crypto.randomUUID()}`;
      await newTarget(name);
      await expect(newTarget(name)).rejects.toThrow();
    });

    it("the pipeline end to end over real tables: opened, acknowledged in Checkstack, then acknowledged externally", async () => {
      const fixture = createFixtureSyncProvider();
      let inboundDeps: PagingSyncInboundDeps | undefined;
      const providers = createPagingSyncProviderRegistry({
        connections: {
          get: async () => ({
            id: "conn-1",
            providerId: PROVIDER,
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
      const sync = new PagingSyncService({
        store,
        providers,
        pageStore: pages,
        systemName: async () => "Checkout",
        userNames: async ({ ids }) => new Map(ids.map((id) => [id, id])),
        pageUrl: () => null,
        schedule: async () => {},
        logger: { warn: () => {}, error: () => {} },
      });
      const target = await newTarget(`e2e-${crypto.randomUUID()}`);
      // Only this target is enabled for the rest of the test.
      for (const row of await store.listTargets()) {
        if (row.id !== target.id)
          await store.updateTarget({ id: row.id, patch: { enabled: false } });
      }
      const page = await newPage();
      await testDb.db.transaction(async (tx) => {
        await sync.record({ pageId: page.id, type: "opened", payload: {}, tx });
      });
      await pages.acknowledge({
        id: page.id,
        userId: "alice",
        via: "ui",
        at: now(),
        onWritten: async ({ tx }) => {
          await sync.record({
            pageId: page.id,
            type: "acknowledged",
            payload: { userId: "alice", via: "ui" },
            tx,
          });
        },
      });
      expect(
        await sync.drain({ pageId: page.id, targetId: target.id }),
      ).toEqual({ delivered: 2, failed: 0 });
      expect(fixture.eventTypes()).toEqual(["opened", "acknowledged"]);
      expect(fixture.calls[1]?.link?.externalId).toBe("INC-1");

      inboundDeps = {
        store,
        pageStore: pages,
        paging: {
          acknowledge: async () => "already",
          resolve: async () => "done",
        },
        mapActor: async () => null,
      };
      expect(
        await fixture.inbound.acknowledge({ externalId: "INC-1" }),
      ).toEqual({
        status: "already-applied",
      });
      expect(await fixture.inbound.resolve({ externalId: "INC-1" })).toEqual({
        status: "applied",
      });
    });
  },
);
