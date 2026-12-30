/**
 * GUARD (real Postgres): which team channel deliveries are sent, taken over or
 * dropped is decided by SQL conditions (the claim, the age of a claim without
 * an outcome, the newer message of a thread), which a fake database cannot
 * check.
 */
import {
  defineNotificationStrategy,
  type ErasedNotificationSendContext,
  type NotificationDeliveryResult,
  type NotificationStrategyRegistry,
  markdownMessageFormat,
  principalKey,
  type RegisteredNotificationStrategy,
} from "@checkstack/notification-backend-api";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SafeDatabase } from "@checkstack/backend-api";
import { secret, Versioned } from "@checkstack/common";
import {
  createMemoryConfig,
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";
import type { DeliveryRetry } from "./delivery-retry";
import { createDigestStore } from "./delivery-stores";
import { resumeFanOuts, runTeamFanOut, type TeamDispatch } from "./fan-out";
import { createFanOutStore, FAN_OUT_LEASE_MS, type TeamFanOut } from "./fan-out-store";
import * as schema from "./schema";
import type { StrategyService } from "./strategy-service";
import {
  addressFingerprint,
  createTeamChannelService,
  teamChannelAddressConfigId,
  teamChannelRecipient,
} from "./team-channels";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("team channel dispatch (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  const sent: string[] = [];
  const retries: DeliveryRetry[] = [];
  let result: NotificationDeliveryResult = { ok: true };
  /** Set while a send must never come back. */
  let hang: (() => Promise<never>) | undefined;
  /** Set while the database commits but its answer never arrives. */
  let loseCommitAnswer = false;
  let now = new Date();
  const later = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb.dispose();
  });
  beforeEach(() => {
    sent.length = 0;
    retries.length = 0;
    result = { ok: true };
    hang = undefined;
    loseCommitAnswer = false;
  });

  /** The test database, whose commits can go unanswered. */
  const serviceDatabase = () =>
    new Proxy(testDb.db, {
      get(target, property) {
        if (property !== "transaction") return Reflect.get(target, property, target);
        return async (...args: Parameters<typeof target.transaction>) => {
          const value = await target.transaction(...args);
          if (loseCommitAnswer) throw new Error("connection lost");
          return value;
        };
      },
    }) as unknown as SafeDatabase<typeof schema>;

  async function setup({
    deliveryMode = "instant",
    secretUrl = false,
  }: { deliveryMode?: "instant" | "daily"; secretUrl?: boolean } = {}) {
    const channelId = randomUUID();
    const teamId = randomUUID();
    const address = new Versioned({ version: 1, schema: z.object({ url: secretUrl ? secret() : z.string() }) });
    await testDb.db.insert(schema.notificationTeamChannels).values({
      id: channelId,
      teamId,
      strategyQualifiedId: "test.hook",
      name: "#ops",
      address: { version: 1, data: { url: "https://hooks.example/abc" } },
      enabled: true,
      deliveryMode,
      verifiedAt: new Date(0),
      createdBy: "manager",
    });
    await testDb.db.insert(schema.notificationTeamFollows).values({
      teamId,
      targetTypeId: "x.thing",
      resourceKey: teamId,
      mode: "follow",
      createdBy: "manager",
    });
    const strategy: RegisteredNotificationStrategy = {
      ...defineNotificationStrategy({
        id: "hook",
        label: "Hook",
        messageFormat: markdownMessageFormat,
        capabilities: { team: true },
        config: new Versioned({ version: 1, schema: z.object({}) }),
        contactResolution: { type: "auth-email" },
        team: {
          address,
          describe: () => "hooks.example",
          toRecipient: ({ address: { url } }) => ({ contact: url, userConfig: undefined }),
        },
        async send({ notification }: ErasedNotificationSendContext) {
          sent.push(notification.title);
          return hang ? hang() : result;
        },
      }),
      qualifiedId: "test.hook",
      ownerPluginId: "test",
      accessRuleId: "test.strategy.hook.use",
    };
    const configService = createMemoryConfig();
    await configService.set({
      id: teamChannelAddressConfigId(channelId),
      config: address,
      data: { url: "https://hooks.example/abc" },
    });
    const service = createTeamChannelService({
      configService,
      database: serviceDatabase(),
      logger: createMockLogger(),
      strategyRegistry: {
        getStrategy: () => strategy,
        getStrategies: () => [strategy],
      } as unknown as NotificationStrategyRegistry,
      strategyService: {
        getStrategyMeta: async () => ({ enabled: true }),
        getStrategyConfig: async () => ({}),
        getLayoutConfig: async () => undefined,
      } as unknown as StrategyService,
      authClient: {
        isManagerOfTeam: async () => ({ isManager: true, isMember: true, teamExists: true }),
        filterTeamsVouchedByManagers: async ({ teamIds }) => ({ teamIds }),
      },
      verification: {
        issue: async () => {
          throw new Error("no codes here");
        },
        inspect: async () => undefined,
        confirm: async () => ({
          ok: true,
          subject: `team-channel:${channelId}`,
          context: {
            address: addressFingerprint({ url: "https://hooks.example/abc" }),
          },
        }),
      },
      cacheScope: {} as never,
      getResourceAccessResolver: () => ({
        targetTypeIds: ["x.thing"],
        filterReadable: async ({ principals, resourceKeys }) =>
          new Map(principals.map((p) => [principalKey(p), new Set(resourceKeys)])),
      }),
      digests: createDigestStore({ db: testDb.db as unknown as SafeDatabase<typeof schema> }),
      interactions: { createActions: async () => new Map() },
      acknowledgeActions: createAcknowledgeActionRegistry(),
      buildDigest: () => {
        throw new Error("no digests here");
      },
      enqueueRetry: async ({ data }) => {
        retries.push(data);
      },
      now: () => now,
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
    });
    const dispatch = ({
      title,
      key,
      raisedAt = now,
      resumed = false,
      importance = "critical",
    }: {
      importance?: "warning" | "critical";
      title: string;
      key: string;
      raisedAt?: Date;
      resumed?: boolean;
    }) =>
      service.dispatch({
        alertTypeId: "x.alert",
        readRuleIds: [],
        about: [{ targetTypeId: "x.thing", resourceKey: teamId }],
        importance,
        environmentId: null,
        idempotencyKey: key,
        payload: { title, importance, type: "notification" },
        thread: { key: "thread-1", event: "update" },
        raisedAt,
        resumed,
      });
    return { service, dispatch, channelId };
  }

  it("a code confirms the channel only while nobody changed it since it was read", async () => {
    const { service, channelId } = await setup();
    const { id, updatedAt } = schema.notificationTeamChannels;
    const read = async () => {
      const [row] = await testDb.db
        .select()
        .from(schema.notificationTeamChannels)
        .where(eq(id, channelId));
      if (!row) throw new Error("expected the channel");
      return row;
    };
    // The database writes this time itself, with microseconds.
    await testDb.db
      .update(schema.notificationTeamChannels)
      .set({ verifiedAt: null, updatedAt: sql`now()` })
      .where(eq(id, channelId));
    const row = await read();
    const confirm = () =>
      service.confirm({
        user: { type: "user", id: "manager", accessRules: [] },
        row,
        challengeId: "c",
        code: "1",
      });
    await testDb.db
      .update(schema.notificationTeamChannels)
      .set({ updatedAt: sql`${updatedAt} + interval '1 second'` })
      .where(eq(id, channelId));
    expect(await confirm()).toEqual({ ok: false, reason: "not-found" });
    expect((await read()).verifiedAt).toBeNull();
    await testDb.db
      .update(schema.notificationTeamChannels)
      .set({ updatedAt: sql`${updatedAt} - interval '1 second'` })
      .where(eq(id, channelId));
    expect(await confirm()).toEqual({ ok: true });
    expect((await read()).verifiedAt).not.toBeNull();
  });

  it("the channel's own copy of an address loses a field that became secret", async () => {
    const { service, channelId } = await setup({ secretUrl: true });
    await service.healStoredAddresses({
      advisoryLock: { tryAcquire: async () => ({ release: async () => {} }) },
    });
    const [row] = await testDb.db
      .select()
      .from(schema.notificationTeamChannels)
      .where(eq(schema.notificationTeamChannels.id, channelId));
    expect(row?.address).toEqual({ version: 1, data: {} });
    expect(row?.verifiedAt).not.toBeNull();
  });

  /** The first run claims its delivery, then its pod dies while sending. */
  async function dieWhileSending(run: () => Promise<unknown>) {
    let reached = () => {};
    const sending = new Promise<void>((resolve) => {
      reached = resolve;
    });
    hang = () => {
      reached();
      return new Promise<never>(() => {});
    };
    void run();
    await sending;
    hang = undefined;
    sent.length = 0;
  }

  it("takes over a claim whose pod is gone, and only then", async () => {
    const { dispatch } = await setup();
    const raisedAt = now;
    const resume = () => dispatch({ title: "Down", key: "k1", raisedAt, resumed: true });
    // The claim is always a little later than the alert itself.
    later(5);
    await dieWhileSending(() => dispatch({ title: "Down", key: "k1", raisedAt }));

    // Nobody can tell yet whether the send still runs: come back later.
    later(60_000);
    expect(await resume()).toEqual({ deliveredChannels: 0, failedChannels: 1 });
    expect(sent).toEqual([]);

    later(3 * 60_000);
    const runs = await Promise.all([resume(), resume()]);
    expect(runs.reduce((sum, run) => sum + run.deliveredChannels, 0)).toBe(1);
    expect(sent).toEqual(["Down"]);

    later(3 * 60_000);
    expect(await resume()).toEqual({ deliveredChannels: 0, failedChannels: 0 });
    expect(sent).toEqual(["Down"]);
  });

  it("a threaded alert whose pod dies while sending is finished by the next one", async () => {
    const { dispatch } = await setup();
    const store = createFanOutStore({ db: testDb.db as unknown as SafeDatabase<typeof schema> });
    const logger = createMockLogger();
    const clock = () => now;
    const dispatchTeam: TeamDispatch = ({ fanOut, raisedAt, resumed }) =>
      dispatch({ title: fanOut.message.title, key: "k1", raisedAt, resumed });
    const fanOut: TeamFanOut = {
      message: { title: "Down", importance: "critical", type: "notification" },
      alertTypeId: "x.alert",
      readRuleIds: [],
      about: [],
      environmentId: null,
      idempotencyKey: "k1",
    };
    const claim = { token: "gone", now };
    const { id } = await store.insertTeam({ payload: fanOut, claim });
    later(5);
    await dieWhileSending(() =>
      runTeamFanOut({
        store,
        logger,
        dispatch: dispatchTeam,
        id,
        token: claim.token,
        attempts: 1,
        fanOut,
        raisedAt: claim.now,
        resumed: false,
        now: clock,
      }),
    );
    later(FAN_OUT_LEASE_MS);
    const users = {
      start: async () => {
        throw new Error("no people here");
      },
    };
    const tick = () => resumeFanOuts({ store, users, dispatchTeam, logger, now: clock });
    expect(await tick()).toEqual({ resumed: 1, dropped: 0 });
    expect(sent).toEqual(["Down"]);
    later(FAN_OUT_LEASE_MS);
    expect(await tick()).toEqual({ resumed: 0, dropped: 0 });
  });

  /** The statement fails in the database for as long as `run` takes. */
  async function whileFailing({ on, run }: { on: string; run: () => Promise<unknown> }) {
    await testDb.pool.query(
      `CREATE OR REPLACE FUNCTION fail_for_test() RETURNS trigger LANGUAGE plpgsql
       AS $$ BEGIN RAISE EXCEPTION 'database blip'; END $$`,
    );
    await testDb.pool.query(
      `CREATE TRIGGER blip BEFORE ${on} FOR EACH ROW EXECUTE FUNCTION fail_for_test()`,
    );
    try {
      await run();
    } finally {
      await testDb.pool.query(`DROP TRIGGER blip ON ${on.split(" ON ")[1]}`);
    }
  }

  it.each([
    "INSERT ON notification_digest_items",
    "UPDATE ON notification_team_deliveries",
  ])("holds an alert for the digest exactly once after a failed %s", async (on) => {
    const { dispatch, channelId } = await setup({ deliveryMode: "daily" });
    const { notificationDigestItems: items, notificationTeamDeliveries: deliveries } = schema;
    const held = () =>
      testDb.db.select().from(items).where(eq(items.userId, teamChannelRecipient(channelId)));
    const alert = { title: "Down", key: "h1", raisedAt: now, importance: "warning" } as const;
    await whileFailing({
      on,
      run: async () => {
        // The caller has to come back, and nothing half done is left behind.
        expect(await dispatch(alert)).toEqual({
          deliveredChannels: 0,
          failedChannels: 1,
        });
      },
    });
    expect(await held()).toEqual([]);

    const resume = () => dispatch({ ...alert, resumed: true });
    for (let run = 0; run < 2; run += 1) {
      expect((await resume()).failedChannels).toBe(0);
      later(3 * 60_000);
    }
    expect((await held()).map((item) => item.payload.title)).toEqual(["Down"]);
    expect(
      await testDb.db
        .select({ status: deliveries.status, errorMessage: deliveries.errorMessage })
        .from(deliveries)
        .where(eq(deliveries.teamChannelId, channelId)),
    ).toEqual([{ status: "success", errorMessage: null }]);
  });

  it("holds an alert once when the answer to the commit was lost", async () => {
    const { dispatch, channelId } = await setup({ deliveryMode: "daily" });
    const { notificationDigestItems: items } = schema;
    const alert = { title: "Down", key: "h2", raisedAt: now, importance: "warning" } as const;
    loseCommitAnswer = true;
    expect(await dispatch(alert)).toEqual({ deliveredChannels: 0, failedChannels: 1 });
    loseCommitAnswer = false;
    expect(await dispatch({ ...alert, resumed: true })).toEqual({
      deliveredChannels: 0,
      failedChannels: 0,
    });
    const held = await testDb.db
      .select()
      .from(items)
      .where(eq(items.userId, teamChannelRecipient(channelId)));
    expect(held.map((item) => item.payload.title)).toEqual(["Down"]);
  });

  it("never takes the alert's own delivery for a newer message", async () => {
    const { dispatch, channelId } = await setup();
    const raisedAt = now;
    later(5);
    // As an older version stored it: with the time of the claim.
    await testDb.db.insert(schema.notificationTeamDeliveries).values({
      teamChannelId: channelId,
      idempotencyKey: "k1",
      alertTypeId: "x.alert",
      title: "Down",
      status: "failure",
      errorMessage: "pending",
      attemptedAt: now,
      createdAt: now,
      threadKey: "thread-1",
    });
    later(4 * 60_000);
    expect(await dispatch({ title: "Down", key: "k1", raisedAt, resumed: true })).toEqual({
      deliveredChannels: 1,
      failedChannels: 0,
    });
    expect(sent).toEqual(["Down"]);
  });

  it("does not finish an alert a newer one of the thread replaced", async () => {
    const { dispatch } = await setup();
    const raisedAt = now;
    await dieWhileSending(() => dispatch({ title: "Down", key: "k1", raisedAt }));
    later(60_000);
    await dispatch({ title: "Recovered", key: "k2" });
    later(3 * 60_000);
    expect(await dispatch({ title: "Down", key: "k1", raisedAt, resumed: true })).toEqual({
      deliveredChannels: 0,
      failedChannels: 0,
    });
    expect(sent).toEqual(["Recovered"]);
  });

  it("a retry never arrives after a newer message, on a channel without thread roots", async () => {
    const { service, dispatch } = await setup();
    result = { ok: false, failure: "retryable", error: "503" };
    await dispatch({ title: "Down", key: "k1" });
    const [retry] = retries;
    if (retry?.kind !== "team-channel") throw new Error("expected a team retry");
    result = { ok: true };
    later(5000);
    await dispatch({ title: "Recovered", key: "k2" });
    await service.retryDelivery({ data: retry });
    expect(sent).toEqual(["Down", "Recovered"]);
  });

  it("a retry goes out while it is the newest message of the thread", async () => {
    const { service, dispatch } = await setup();
    result = { ok: false, failure: "retryable", error: "503" };
    await dispatch({ title: "Down", key: "k1" });
    const [retry] = retries;
    if (retry?.kind !== "team-channel") throw new Error("expected a team retry");
    result = { ok: true };
    await service.retryDelivery({ data: retry });
    expect(sent).toEqual(["Down", "Down"]);
  });
});
