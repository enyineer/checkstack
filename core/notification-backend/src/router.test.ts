import { testPluginMetadata } from "@checkstack/common";
import { type NotificationStrategy, type NotificationStrategyRegistry, principalKey, type NotificationReadPrincipal, type NotificationAudienceEvent, type NotificationAudienceSink } from "@checkstack/notification-backend-api";
import { afterAll, beforeAll, describe, it, expect, mock } from "bun:test";
import { call, ORPCError } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { AuthUser } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { createNotificationRouter } from "./router";
import type { NotificationCache } from "./cache";
import type { AudienceDispatchClaims } from "./audience-dispatch";
import { AudienceSinkDeliveryError } from "./audience-dispatch";
import * as schema from "./schema";
import { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

/**
 * Notification router tests.
 *
 * Covers:
 *  - `getNotifications` paginated read + `unreadOnly` filter shape.
 *  - `notifyFollowers` dispatch fan-out: zero followers, N followers (insert +
 *    signal per recipient), `excludeUserIds`, parent edges + mutes, the
 *    importance floor, an empty `about`, NOT_FOUND / FORBIDDEN, read-access
 *    filtering and the once-per-strategy config reads of external delivery.
 *  - `sendTransactional` / `sendRawEmail` external delivery.
 *  - `setFollow` / `unfollow`: read-access NOT_FOUND, BAD_REQUEST for alert
 *    types not followable on the target, "everything" without a target.
 *
 * The DB doubles never reach a real database. The follow engine itself runs
 * for real against seeded rows (see `createTableDb`); its SQL is covered by
 * `follow-engine.it.test.ts`.
 */

// ---------------------------------------------------------------------------
// Shared test doubles
// ---------------------------------------------------------------------------

function makeLogger(): Logger {
  return {
    info: mock(),
    error: mock(),
    warn: mock(),
    debug: mock(),
  };
}

/**
 * A cache double that calls each loader directly (no caching, no
 * invalidation tracking). Lets tests focus on the underlying read /
 * write path.
 */
const passthroughCache: NotificationCache = {
  wrapUnread: (_userId, loader) => loader(),
  wrapNotifications: (_userId, _filters, loader) => loader(),
  invalidateForUser: async () => {},
  scope: {} as NotificationCache["scope"],
};

/**
 * The router accepts a `SignalService`-shaped dependency but the
 * procedures under test only call `sendToUser` in fire-and-forget mode.
 * We record the calls so dispatch tests can assert the signal fan-out
 * without standing up the real signal service.
 */
function makeSignalService(): {
  sendToUser: ReturnType<typeof mock>;
} {
  return { sendToUser: mock(async () => {}) };
}

/**
 * Build a thenable that resolves to `data` and also responds to a
 * `.where(...)` call by recording the invocation and resolving to the
 * same data. This is the shape Drizzle composes when a `.where()` may
 * or may not be appended after `.from()`.
 */
function buildThenable<T>(
  data: T,
  onWhere?: () => void,
): {
  where: ReturnType<typeof mock>;
  then: (
    onFulfilled?: (value: T) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise<unknown>;
  limit: ReturnType<typeof mock>;
  offset: ReturnType<typeof mock>;
  orderBy: ReturnType<typeof mock>;
  innerJoin: ReturnType<typeof mock>;
} {
  const resolveAs = (): Promise<T> => Promise.resolve(data);
  const self = {
    where: mock(() => {
      onWhere?.();
      return self;
    }),
    limit: mock(() => self),
    offset: mock(() => self),
    orderBy: mock(() => self),
    innerJoin: mock(() => self),
    then: (
      onFulfilled?: (value: T) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => resolveAs().then(onFulfilled, onRejected),
  };
  return self;
}

// ---------------------------------------------------------------------------
// getNotifications
// ---------------------------------------------------------------------------

const USER_NOTIFICATION_FIXTURE = {
  id: "00000000-0000-4000-8000-aaaaaaaaaaaa",
  userId: "user-1",
  title: "Hello",
  body: "World",
  action: null,
  importance: "info" as const,
  isRead: false,
  collapseKey: null,
  subjects: null,
  createdAt: new Date("2026-05-25T12:00:00Z"),
};

const READ_NOTIFICATION_FIXTURE = {
  ...USER_NOTIFICATION_FIXTURE,
  id: "00000000-0000-4000-8000-bbbbbbbbbbbb",
  isRead: true,
  title: "Old",
};

/**
 * Capturing select db for `getNotifications`. The service.ts code does
 * two parallel `.select().from(notifications).where(...)...` chains:
 *  - rows: `.select().from(...).where(...).orderBy(...).limit(...).offset(...)`
 *  - count: `.select({ count }).from(...).where(...)`
 *
 * We disambiguate by the projection arg, same trick as
 * `delivery-attempts.test.ts`.
 */
function createGetNotificationsDb({
  rows,
  total,
}: {
  rows: ReadonlyArray<typeof USER_NOTIFICATION_FIXTURE>;
  total: number;
}): {
  db: unknown;
  whereCalls: { count: number };
} {
  const whereCalls = { count: 0 };
  const onWhere = () => {
    whereCalls.count += 1;
  };

  const db = {
    select: mock((projection?: unknown) => {
      const isCount = !!projection;
      const data = isCount ? [{ count: total }] : rows;
      const thenable = buildThenable(data, onWhere);
      return { from: mock(() => thenable) };
    }),
  };

  return { db, whereCalls };
}

function buildRouterForReads({
  db,
}: {
  db: unknown;
}): ReturnType<typeof createNotificationRouter> {
  return createNotificationRouter({
    database: db as never,
    verification: {} as never,
    configService: {} as never,
    signalService: makeSignalService() as never,
    strategyRegistry: { getStrategies: () => [] } as never,
    rpcApi: { forPlugin: () => ({}) } as never,
    logger: makeLogger() as never,
    cache: passthroughCache,
  });
}

describe("notification router · getNotifications", () => {
  const adminUser = {
    type: "user" as const,
    id: "user-1",
    accessRules: ["*"],
  };

  it("returns the canonical { items, total, limit, offset } envelope", async () => {
    const { db } = createGetNotificationsDb({
      rows: [USER_NOTIFICATION_FIXTURE],
      total: 1,
    });
    const router = buildRouterForReads({ db });

    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user: adminUser,
    });

    const result = await call(
      router.getNotifications,
      { limit: 20, offset: 0, unreadOnly: false },
      { context },
    );

    expect(result.total).toBe(1);
    expect(result.limit).toBe(20);
    expect(result.offset).toBe(0);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].id).toBe(USER_NOTIFICATION_FIXTURE.id);
    expect(result.items[0].title).toBe("Hello");
  });

  it("honors the supplied limit and offset on the response envelope", async () => {
    const { db } = createGetNotificationsDb({
      rows: [],
      total: 42,
    });
    const router = buildRouterForReads({ db });

    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user: adminUser,
    });

    const result = await call(
      router.getNotifications,
      { limit: 5, offset: 10, unreadOnly: false },
      { context },
    );

    // Pagination math is the service's job (offset arithmetic), so we
    // only assert the envelope echoes back what the caller asked for.
    expect(result.limit).toBe(5);
    expect(result.offset).toBe(10);
    expect(result.total).toBe(42);
    expect(result.items).toHaveLength(0);
  });

  it("applies a where clause on both the rows and count queries when unreadOnly is true", async () => {
    // service.ts builds a single `whereClause` and threads it into BOTH
    // the rows and count queries. Each `.where(...)` invocation
    // increments our counter, so we expect exactly two calls.
    const { db, whereCalls } = createGetNotificationsDb({
      rows: [USER_NOTIFICATION_FIXTURE],
      total: 1,
    });
    const router = buildRouterForReads({ db });

    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user: adminUser,
    });

    await call(
      router.getNotifications,
      { limit: 20, offset: 0, unreadOnly: true },
      { context },
    );

    // One where for rows, one for count. The unreadOnly filter is
    // composed *into* the same predicate (an additional `eq(isRead,
    // false)` AND), so it does not produce extra `.where()` calls -
    // but it does produce them on both queries. We assert the dual
    // path applied.
    expect(whereCalls.count).toBe(2);
  });

  it("maps null DB columns to undefined on the output items", async () => {
    const { db } = createGetNotificationsDb({
      rows: [USER_NOTIFICATION_FIXTURE, READ_NOTIFICATION_FIXTURE],
      total: 2,
    });
    const router = buildRouterForReads({ db });

    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user: adminUser,
    });

    const result = await call(
      router.getNotifications,
      { limit: 20, offset: 0, unreadOnly: false },
      { context },
    );

    expect(result.items).toHaveLength(2);
    for (const item of result.items) {
      // The router collapses `null` -> `undefined` for these columns so
      // the contract output (which uses `optional()` not `nullable()`)
      // validates.
      expect(item.action).toBeUndefined();
      expect(item.collapseKey).toBeUndefined();
      expect(item.subjects).toBeUndefined();
    }
  });
});

// ---------------------------------------------------------------------------
// Table-routed DB double (notifyFollowers, setFollow, unfollow)
// ---------------------------------------------------------------------------

/**
 * A DB double that routes every `select().from(table)` by the TABLE handle
 * (never by call order, so it survives `Promise.all` inside the handlers) and
 * records every insert / delete.
 *
 * It ignores `.where(...)`: every read of a table returns all its seeded rows.
 * That is harmless for the follow engine, which keys stored parent edges and
 * follow rows by `(targetTypeId, resourceKey)` after loading them, so the REAL
 * `resolveFollowRecipients` / `decideFollow` / read-access filter run against
 * the seeded rows exactly as they would against the filtered SQL result.
 */
interface RecordedInsert {
  table: unknown;
  rows: Array<Record<string, unknown>>;
  onConflictDoUpdate?: { target: unknown; set: Record<string, unknown> };
}

interface TableDbCapture {
  inserts: RecordedInsert[];
  deletes: Array<{ table: unknown; where: unknown[] }>;
}

function createTableDb({
  rowsByTable,
}: {
  rowsByTable: ReadonlyArray<readonly [unknown, ReadonlyArray<unknown>]>;
}): { db: unknown; capture: TableDbCapture } {
  const tables = new Map<unknown, ReadonlyArray<unknown>>(rowsByTable);
  const capture: TableDbCapture = { inserts: [], deletes: [] };
  // The notifications table has a UNIQUE (userId, idempotencyKey): a retried
  // `notifyFollowers` with the same key inserts no second row. Model it here so
  // the retry tests see the same dedupe the real database enforces.
  const seenNotificationKeys = new Set<string>();
  const fromTable = (table: unknown) => buildThenable(tables.get(table) ?? []);

  const db = {
    select: mock(() => ({ from: mock(fromTable) })),
    selectDistinct: mock(() => ({ from: mock(fromTable) })),
    insert: mock((table: unknown) => ({
      values: mock(
        (values: Record<string, unknown> | Array<Record<string, unknown>>) => {
          const allRows = Array.isArray(values) ? values : [values];
          const rows =
            table === schema.notifications
              ? allRows.filter((row) => {
                  if (row.idempotencyKey === null || row.idempotencyKey === undefined) {
                    return true;
                  }
                  const key = `${String(row.userId)}|${String(row.idempotencyKey)}`;
                  if (seenNotificationKeys.has(key)) return false;
                  seenNotificationKeys.add(key);
                  return true;
                })
              : allRows;
          const recorded: RecordedInsert = { table, rows };
          capture.inserts.push(recorded);
          // The notifications insert asks for `{ id, userId }` back.
          const returning = mock(async () =>
            rows.map((row, index) => ({
              id: `notif-${index + 1}`,
              userId: String(row.userId),
            })),
          );
          return {
            returning,
            onConflictDoUpdate: mock(
              async (config: {
                target: unknown;
                set: Record<string, unknown>;
              }) => {
                recorded.onConflictDoUpdate = config;
              },
            ),
            // Awaitable on its own, or chained with `.returning()`.
            onConflictDoNothing: mock(() => Object.assign(Promise.resolve(), { returning })),
          };
        },
      ),
    })),
    update: mock(() => ({
      set: mock(() => ({
        where: mock(() => ({ returning: mock(async () => [{ id: "claimed" }]) })),
      })),
    })),
    delete: mock((table: unknown) => {
      const recorded: { table: unknown; where: unknown[] } = { table, where: [] };
      capture.deletes.push(recorded);
      return {
        where: mock((condition: unknown) => {
          recorded.where.push(condition);
          return {
            ...buildThenable([]),
            returning: mock(async () => []),
          };
        }),
      };
    }),
    transaction: mock((cb: (tx: unknown) => unknown) => cb(db)),
  };
  return { db, capture };
}

function insertsInto(capture: TableDbCapture, table: unknown): RecordedInsert[] {
  return capture.inserts.filter((insert) => insert.table === table);
}

// ---------------------------------------------------------------------------
// notifyFollowers (dispatch fan-out)
// ---------------------------------------------------------------------------

const SYSTEM_TARGET = "catalog.system";
const GROUP_TARGET = "catalog.group";

/** The alert type row the dispatch tests send (owned by `my-plugin`). */
const ALERT_TYPE_ROW = {
  alertTypeId: "my-plugin.alerts",
  ownerPlugin: "my-plugin",
  localId: "alerts",
  displayTitle: "Alerts",
  displayDescription: "Alert notifications",
  displayIconName: null,
  aboutTargetTypeIds: [SYSTEM_TARGET],
  readRuleIds: [] as string[],
  registeredAt: new Date(),
};

function followRow({
  userId,
  targetTypeId = SYSTEM_TARGET,
  resourceKey = "system-1",
  mode = "follow",
  alertTypeIds = null,
  minImportance = "info",
}: {
  userId: string;
  targetTypeId?: string;
  resourceKey?: string;
  mode?: "follow" | "mute";
  alertTypeIds?: string[] | null;
  minImportance?: "info" | "warning" | "critical";
}) {
  return {
    userId,
    targetTypeId,
    resourceKey,
    mode,
    alertTypeIds,
    minImportance,
    label: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

interface DispatchScenario {
  alertType?: typeof ALERT_TYPE_ROW | null;
  follows: ReadonlyArray<ReturnType<typeof followRow>>;
  parentEdges?: ReadonlyArray<{
    childTargetTypeId: string;
    childResourceKey: string;
    parentTargetTypeId: string;
    parentResourceKey: string;
  }>;
}

function createDispatchDb(scenario: DispatchScenario): {
  db: unknown;
  capture: TableDbCapture;
} {
  const alertType =
    scenario.alertType === undefined ? ALERT_TYPE_ROW : scenario.alertType;
  return createTableDb({
    rowsByTable: [
      [schema.alertTypes, alertType ? [alertType] : []],
      [schema.notificationFollows, scenario.follows],
      [schema.notificationResourceParents, scenario.parentEdges ?? []],
    ],
  });
}

/**
 * Build the notification router wired up for a dispatch test. The
 * strategy registry returns an empty list so the external-delivery
 * fan-out exits immediately (the external path has its own describe block).
 */
function buildRouterForDispatch({
  db,
  signalService,
  getResourceAccessResolver,
  getAudienceSinks,
  audienceClaims,
}: {
  db: unknown;
  signalService: ReturnType<typeof makeSignalService>;
  getResourceAccessResolver?: Parameters<
    typeof createNotificationRouter
  >[0]["getResourceAccessResolver"];
  getAudienceSinks?: Parameters<
    typeof createNotificationRouter
  >[0]["getAudienceSinks"];
  audienceClaims?: Parameters<
    typeof createNotificationRouter
  >[0]["audienceClaims"];
}): ReturnType<typeof createNotificationRouter> {
  return createNotificationRouter({
    database: db as never,
    verification: {} as never,
    configService: {} as never,
    signalService: signalService as never,
    strategyRegistry: {
      getStrategies: () => [],
      getStrategy: () => undefined,
    } as never,
    rpcApi: {
      forPlugin: () => ({
        getUserById: async () => null,
        listPrivateObjectIds: async () => [],
      }),
    } as never,
    logger: makeLogger() as never,
    cache: passthroughCache,
    getResourceAccessResolver,
    getAudienceSinks,
    audienceClaims,
  });
}

const dispatchServiceCaller = {
  type: "service" as const,
  id: "service-caller",
  pluginId: "my-plugin",
  accessRules: ["*"],
};

const ABOUT_SYSTEM_1 = [{ targetTypeId: SYSTEM_TARGET, resourceKey: "system-1" }];

// `subjects` is required by the contract (min 1) so every notification can be
// cross-referenced back to its triggering entity.
const SUBJECTS_FIXTURE = [
  { kind: SYSTEM_TARGET, id: "system-1", name: "API Gateway" },
];

async function expectOrpcError(
  promise: Promise<unknown>,
  code: string,
): Promise<ORPCError<string, unknown>> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ORPCError);
  const error = caught as ORPCError<string, unknown>;
  expect(error.code).toBe(code);
  return error;
}

describe("notification router · notifyFollowers (dispatch)", () => {
  const dispatch = async ({
    scenario,
    input = {},
    user = dispatchServiceCaller,
    getResourceAccessResolver,
  }: {
    scenario: DispatchScenario;
    input?: Partial<{
      about: Array<{
        targetTypeId: string;
        resourceKey: string;
        parents?: Array<{ targetTypeId: string; resourceKey: string }>;
      }>;
      excludeUserIds: string[];
      importance: "info" | "warning" | "critical";
      alertTypeId: string;
    }>;
    user?: AuthUser;
    getResourceAccessResolver?: Parameters<
      typeof createNotificationRouter
    >[0]["getResourceAccessResolver"];
  }) => {
    const { db, capture } = createDispatchDb(scenario);
    const signalService = makeSignalService();
    const router = buildRouterForDispatch({
      db,
      signalService,
      getResourceAccessResolver,
    });
    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user,
    });
    const result = call(
      router.notifyFollowers,
      {
        alertTypeId: ALERT_TYPE_ROW.alertTypeId,
        about: ABOUT_SYSTEM_1,
        title: "Heads up",
        body: "Something happened",
        subjects: SUBJECTS_FIXTURE,
        ...input,
      },
      { context },
    );
    return { result, capture, signalService };
  };

  const notificationRows = (capture: TableDbCapture) =>
    insertsInto(capture, schema.notifications).flatMap((i) => i.rows);

  it("returns notifiedCount=0 and does not insert when nobody follows", async () => {
    const { result, capture, signalService } = await dispatch({
      scenario: { follows: [] },
    });
    expect((await result).notifiedCount).toBe(0);
    expect(insertsInto(capture, schema.notifications)).toHaveLength(0);
    expect(signalService.sendToUser).not.toHaveBeenCalled();
  });

  it("inserts one notification per follower and emits a signal for each", async () => {
    const { result, capture, signalService } = await dispatch({
      scenario: {
        follows: [
          followRow({ userId: "user-1" }),
          // Following everything reaches every resource.
          followRow({
            userId: "user-2",
            targetTypeId: "notification.everything",
            resourceKey: "all",
          }),
        ],
      },
    });
    expect((await result).notifiedCount).toBe(2);
    const rows = notificationRows(capture);
    expect(rows.map((r) => r.userId).toSorted()).toEqual(["user-1", "user-2"]);
    expect(rows[0]).toMatchObject({
      title: "Heads up",
      body: "Something happened",
      importance: "info",
    });
    expect(signalService.sendToUser).toHaveBeenCalledTimes(2);
  });

  it("excludes users in excludeUserIds from the recipient list", async () => {
    const { result, capture } = await dispatch({
      scenario: {
        follows: [followRow({ userId: "user-1" }), followRow({ userId: "user-2" })],
      },
      input: { excludeUserIds: ["user-1"] },
    });
    expect((await result).notifiedCount).toBe(1);
    expect(notificationRows(capture).map((r) => r.userId)).toEqual(["user-2"]);
  });

  it("reaches a group follower through a stored parent edge unless the system is muted", async () => {
    const { result, capture } = await dispatch({
      scenario: {
        parentEdges: [
          {
            childTargetTypeId: SYSTEM_TARGET,
            childResourceKey: "system-1",
            parentTargetTypeId: GROUP_TARGET,
            parentResourceKey: "group-1",
          },
        ],
        follows: [
          followRow({ userId: "group-fan", targetTypeId: GROUP_TARGET, resourceKey: "group-1" }),
          followRow({ userId: "muter", targetTypeId: GROUP_TARGET, resourceKey: "group-1" }),
          followRow({ userId: "muter", mode: "mute" }),
        ],
      },
    });
    expect((await result).notifiedCount).toBe(1);
    expect(notificationRows(capture).map((r) => r.userId)).toEqual(["group-fan"]);
  });

  it("skips followers whose importance floor the notification does not meet", async () => {
    const { result, capture } = await dispatch({
      scenario: {
        follows: [
          followRow({ userId: "everything", minImportance: "info" }),
          followRow({ userId: "critical-only", minImportance: "critical" }),
        ],
      },
      input: { importance: "warning" },
    });
    expect((await result).notifiedCount).toBe(1);
    expect(notificationRows(capture)).toEqual([
      expect.objectContaining({ userId: "everything", importance: "warning" }),
    ]);
  });

  it("reaches only followers of everything when `about` is empty", async () => {
    const { result, capture } = await dispatch({
      scenario: {
        follows: [
          followRow({ userId: "system-fan" }),
          followRow({
            userId: "everything-fan",
            targetTypeId: "notification.everything",
            resourceKey: "all",
          }),
        ],
      },
      input: { about: [] },
    });
    expect((await result).notifiedCount).toBe(1);
    expect(notificationRows(capture).map((r) => r.userId)).toEqual(["everything-fan"]);
  });

  it("throws NOT_FOUND when the alert type is not registered", async () => {
    const { result } = await dispatch({
      scenario: { alertType: null, follows: [followRow({ userId: "user-1" })] },
      input: { alertTypeId: "my-plugin.nope" },
    });
    await expectOrpcError(result, "NOT_FOUND");
  });

  it("throws FORBIDDEN when a service caller dispatches another plugin's alert type", async () => {
    const { result, capture } = await dispatch({
      scenario: {
        alertType: { ...ALERT_TYPE_ROW, ownerPlugin: "other-plugin" },
        follows: [followRow({ userId: "user-1" })],
      },
    });
    await expectOrpcError(result, "FORBIDDEN");
    expect(insertsInto(capture, schema.notifications)).toHaveLength(0);
  });

  it("lets a user caller with the send rule dispatch any plugin's alert type", async () => {
    const { result } = await dispatch({
      scenario: {
        alertType: { ...ALERT_TYPE_ROW, ownerPlugin: "other-plugin" },
        follows: [followRow({ userId: "user-1" })],
      },
      user: { type: "user", id: "automation-account", accessRules: ["*"] },
    });
    expect((await result).notifiedCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// notifyFollowers · external-audience sink retry
// ---------------------------------------------------------------------------

/** Claims shared like the Postgres table: one set for every "pod". */
function sharedAudienceClaims(): AudienceDispatchClaims {
  const seen = new Set<string>();
  const keyOf = ({
    sinkId,
    idempotencyKey,
  }: {
    sinkId: string;
    idempotencyKey: string;
  }) => `${sinkId}|${idempotencyKey}`;
  return {
    claim: async (args) => {
      const key = keyOf(args);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
    release: async (args) => {
      seen.delete(keyOf(args));
    },
    prune: async () => {},
  };
}

describe("notification router · notifyFollowers (audience sink retry)", () => {
  const baseUrl = process.env.BASE_URL;
  beforeAll(() => {
    process.env.BASE_URL = "https://cs.example.com";
  });
  afterAll(() => {
    if (baseUrl === undefined) delete process.env.BASE_URL;
    else process.env.BASE_URL = baseUrl;
  });

  const notificationRows = (capture: TableDbCapture) =>
    insertsInto(capture, schema.notifications).flatMap((i) => i.rows);

  const buildSinkScenario = () => {
    const deliveredEvents: NotificationAudienceEvent[] = [];
    const flakyEvents: NotificationAudienceEvent[] = [];
    let flakyDown = true;
    const sinks: NotificationAudienceSink[] = [
      {
        id: "test.system-sink",
        resourceType: SYSTEM_TARGET,
        deliver: async ({ event }) => {
          deliveredEvents.push(event);
        },
      },
      {
        id: "test.group-sink",
        resourceType: GROUP_TARGET,
        deliver: async ({ event }) => {
          if (flakyDown) throw new Error("smtp down");
          flakyEvents.push(event);
        },
      },
    ];
    return {
      sinks,
      deliveredEvents,
      flakyEvents,
      setFlakyDown: (down: boolean) => {
        flakyDown = down;
      },
    };
  };

  const notify = (
    router: ReturnType<typeof createNotificationRouter>,
    idempotencyKey: string | undefined,
    externalBody?: string | null,
  ) =>
    call(
      router.notifyFollowers,
      {
        alertTypeId: ALERT_TYPE_ROW.alertTypeId,
        about: ABOUT_SYSTEM_1,
        title: "Heads up",
        body: "Something happened",
        externalBody,
        subjects: SUBJECTS_FIXTURE,
        action: { label: "Open", url: "/incidents/1" },
        idempotencyKey,
      },
      {
        context: createMockRpcContext({
          pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
          user: dispatchServiceCaller,
        }),
      },
    );

  it("throws naming the failed sink so the outbox retries; the retry delivers only the failed sink, once", async () => {
    const scenario = buildSinkScenario();
    const claims = sharedAudienceClaims();
    const { db, capture } = createDispatchDb({
      follows: [followRow({ userId: "user-1" })],
    });
    const router = buildRouterForDispatch({
      db,
      signalService: makeSignalService(),
      getAudienceSinks: () => scenario.sinks,
      audienceClaims: claims,
    });

    // Attempt 1: the user delivery succeeds, one sink fails -> throw naming it.
    let caught: unknown;
    try {
      await notify(router, "evt-1");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AudienceSinkDeliveryError);
    const error = caught as AudienceSinkDeliveryError;
    expect(error.failedSinkIds).toEqual(["test.group-sink"]);
    expect(error.message).toContain("test.group-sink");
    // The delivered sink got the event; the failed one did not.
    expect(scenario.deliveredEvents).toHaveLength(1);
    // Readers outside the app cannot follow a path of the app.
    expect(scenario.deliveredEvents[0]?.link).toBe("https://cs.example.com/incidents/1");
    expect(scenario.flakyEvents).toHaveLength(0);
    // The user delivery still happened exactly once (the throw is LAST).
    expect(notificationRows(capture).map((r) => r.userId)).toEqual(["user-1"]);

    // Retry (same key): the user row is deduped, the delivered sink stays
    // claimed, and only the failed sink is attempted again.
    scenario.setFlakyDown(false);
    const retry = await notify(router, "evt-1");
    expect(retry.notifiedCount).toBe(0);
    expect(scenario.deliveredEvents).toHaveLength(1);
    expect(scenario.flakyEvents).toHaveLength(1);
    // Still exactly one user row across both attempts.
    expect(notificationRows(capture).map((r) => r.userId)).toEqual(["user-1"]);
  });

  it("sends readers without an account the external body, or nothing when it is null", async () => {
    const bodiesFor = async (externalBody: string | null | undefined) => {
      const scenario = buildSinkScenario();
      scenario.setFlakyDown(false);
      const { db, capture } = createDispatchDb({
        follows: [followRow({ userId: "user-1" })],
      });
      const router = buildRouterForDispatch({
        db,
        signalService: makeSignalService(),
        getAudienceSinks: () => scenario.sinks,
        audienceClaims: sharedAudienceClaims(),
      });
      await notify(router, "evt-1", externalBody);
      // A follower with an account always gets the real body.
      expect(notificationRows(capture).map((r) => r.body)).toEqual([
        "Something happened",
      ]);
      return scenario.deliveredEvents.map((event) => event.body);
    };
    expect(await bodiesFor(undefined)).toEqual(["Something happened"]);
    expect(await bodiesFor("Public part")).toEqual(["Public part"]);
    expect(await bodiesFor(null)).toEqual([]);
  });

  it("does not throw for a key-less dispatch (a retry could not dedupe)", async () => {
    const scenario = buildSinkScenario();
    const { db } = createDispatchDb({
      follows: [followRow({ userId: "user-1" })],
    });
    const router = buildRouterForDispatch({
      db,
      signalService: makeSignalService(),
      getAudienceSinks: () => scenario.sinks,
      audienceClaims: sharedAudienceClaims(),
    });
    // No key: the sink failure is logged, never thrown (a retry would resend
    // the sinks that already succeeded).
    const result = await notify(router, undefined);
    expect(result.notifiedCount).toBe(1);
    expect(scenario.deliveredEvents).toHaveLength(1);
    expect(scenario.flakyEvents).toHaveLength(0);
  });
});

describe("notification router · notifyFollowers (resource read access)", () => {
  const dispatchWithResolver = async (
    resolver: Parameters<
      typeof createNotificationRouter
    >[0]["getResourceAccessResolver"],
    about: Array<{
      targetTypeId: string;
      resourceKey: string;
      parents?: Array<{ targetTypeId: string; resourceKey: string }>;
    }> = ABOUT_SYSTEM_1,
  ) => {
    const { db, capture } = createDispatchDb({
      follows: [
        followRow({ userId: "reader" }),
        followRow({ userId: "stale-follower" }),
      ],
    });
    const router = buildRouterForDispatch({
      db,
      signalService: makeSignalService(),
      getResourceAccessResolver: resolver,
    });
    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user: dispatchServiceCaller,
    });
    const result = await call(
      router.notifyFollowers,
      {
        alertTypeId: ALERT_TYPE_ROW.alertTypeId,
        about,
        title: "t",
        body: "b",
        subjects: SUBJECTS_FIXTURE,
      },
      { context },
    );
    const recipients = insertsInto(capture, schema.notifications)
      .flatMap((i) => i.rows)
      .map((r) => r.userId);
    return { result, recipients };
  };

  const readerOnly = mock(
    async ({
      principals,
      resourceKeys,
    }: {
      principals: readonly NotificationReadPrincipal[];
      resourceKeys: readonly string[];
    }) =>
      new Map(
        principals.map((p) => [
          principalKey(p),
          new Set(principalKey(p) === "reader" ? resourceKeys : []),
        ]),
      ),
  );

  it("delivers only to followers who can still read the resource", async () => {
    readerOnly.mockClear();
    const { result, recipients } = await dispatchWithResolver((targetTypeId) =>
      targetTypeId === SYSTEM_TARGET
        ? { targetTypeIds: [SYSTEM_TARGET], filterReadable: readerOnly }
        : undefined,
    );
    expect(result.notifiedCount).toBe(1);
    expect(recipients).toEqual(["reader"]);
    expect(readerOnly).toHaveBeenCalledWith(
      expect.objectContaining({
        targetTypeId: SYSTEM_TARGET,
        resourceKeys: ["system-1"],
      }),
    );
  });

  it("keeps every follower when the target has no resolver", async () => {
    const { recipients } = await dispatchWithResolver(() => undefined);
    expect(recipients.toSorted()).toEqual(["reader", "stale-follower"]);
  });

  it("fails closed when the resolver errors", async () => {
    const { result } = await dispatchWithResolver(() => ({
      targetTypeIds: [SYSTEM_TARGET],
      filterReadable: async () => {
        throw new Error("auth down");
      },
    }));
    expect(result.notifiedCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// notifyFollowers · external-delivery config hoisting (regression)
// ---------------------------------------------------------------------------

/**
 * Poll `predicate` across event-loop turns until it holds. The external
 * fan-out in `notifyFollowers` is fire-and-forget, so the per-recipient sends
 * settle AFTER the handler promise resolves. All the doubles resolve
 * synchronously, so a handful of `setImmediate` turns is enough to flush them.
 */
async function waitFor(
  predicate: () => boolean,
  { tries = 100 }: { tries?: number } = {},
): Promise<void> {
  for (let i = 0; i < tries; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  if (!predicate()) {
    throw new Error("waitFor: condition was not met within the allotted turns");
  }
}

/**
 * A `ConfigService` double that records every `get(configId)` it services so a
 * test can assert HOW MANY TIMES each strategy config was read across a
 * multi-recipient dispatch. Returns canned values keyed by the id suffix the
 * `StrategyService` uses:
 *   - `strategy.<id>.meta`         -> `{ enabled: true }`
 *   - `strategy.<id>.config`       -> a non-null opaque config
 *   - `strategy.<id>.layoutConfig` -> undefined (strategies here declare none)
 *   - `user-pref.<userId>.<id>`    -> the per-user preference (recipient-specific)
 */
function makeCountingConfigService({
  prefByUser = {},
}: {
  prefByUser?: Record<string, { enabled: boolean } | null>;
}): { configService: unknown; getIds: string[] } {
  const getIds: string[] = [];
  const read = async (configId: string) => {
    getIds.push(configId);
    if (configId.endsWith(".meta")) return { enabled: true };
    if (configId.endsWith(".layoutConfig")) return undefined;
    if (configId.startsWith("user-pref.")) {
      for (const [userId, pref] of Object.entries(prefByUser)) {
        if (configId.startsWith(`user-pref.${userId}.`)) return pref;
      }
      return null;
    }
    // strategy.<id>.config — non-null so the strategy is "configured".
    return { opaque: true };
  };
  const configService = {
    get: mock(async ({ id: configId }: { id: string }) => read(configId)),
    // One call reads every row, as the real service does; each id is still
    // recorded so the tests can count the rows read per recipient.
    getMany: mock(
      async ({ entries }: { entries: ReadonlyArray<{ id: string }> }) => {
        const found = new Map<string, unknown>();
        for (const { id } of entries) {
          const value = await read(id);
          if (value !== undefined && value !== null) found.set(id, value);
        }
        return found;
      },
    ),
    set: mock(async () => {}),
  };
  return { configService, getIds };
}

describe("notification router · notifyFollowers (config hoisting)", () => {
  function buildRouterForDelivery({
    db,
    configService,
    sends,
  }: {
    db: unknown;
    configService: unknown;
    sends: Array<{ contact: string }>;
  }): {
    router: ReturnType<typeof createNotificationRouter>;
    send: ReturnType<typeof mock>;
  } {
    const send = mock(async (ctx: { contact: string }) => {
      sends.push({ contact: ctx.contact });
      return { ok: true };
    });
    const router = createNotificationRouter({
      database: db as never,
      verification: {} as never,
      configService: configService as never,
      signalService: makeSignalService() as never,
      strategyRegistry: makeStrategyRegistry([
        { qualifiedId: "my-plugin.email", send },
      ]),
      rpcApi: {
        forPlugin: () => ({
          getUserById: async ({ userId }: { userId: string }) => ({
            id: userId,
            email: `${userId}@example.com`,
            name: userId,
          }),
        }),
      } as never,
      logger: makeLogger() as never,
      cache: passthroughCache,
    });
    return { router, send };
  }

  const dispatchTwoFollowers = async ({
    prefByUser,
  }: {
    prefByUser: Record<string, { enabled: boolean } | null>;
  }) => {
    const { db } = createDispatchDb({
      follows: [followRow({ userId: "user-1" }), followRow({ userId: "user-2" })],
    });
    const { configService, getIds } = makeCountingConfigService({ prefByUser });
    const sends: Array<{ contact: string }> = [];
    const { router, send } = buildRouterForDelivery({ db, configService, sends });
    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user: dispatchServiceCaller,
    });
    const result = await call(
      router.notifyFollowers,
      {
        alertTypeId: ALERT_TYPE_ROW.alertTypeId,
        about: ABOUT_SYSTEM_1,
        title: "Heads up",
        body: "Something happened",
        subjects: SUBJECTS_FIXTURE,
      },
      { context },
    );
    return { result, getIds, sends, send };
  };

  it("reads the recipient-independent strategy config ONCE per strategy while fanning out to every recipient", async () => {
    const { result, getIds, sends, send } = await dispatchTwoFollowers({
      prefByUser: { "user-1": { enabled: true }, "user-2": { enabled: true } },
    });
    expect(result.notifiedCount).toBe(2);

    // Fan-out reaches BOTH recipients, each with their own resolved contact.
    await waitFor(() => send.mock.calls.length === 2);
    expect(sends.map((s) => s.contact).toSorted()).toEqual([
      "user-1@example.com",
      "user-2@example.com",
    ]);

    // The recipient-INDEPENDENT reads happen exactly once despite 2 recipients.
    expect(getIds.filter((id) => id.endsWith(".meta"))).toEqual([
      "strategy.my-plugin.email.meta",
    ]);
    expect(getIds.filter((id) => id.endsWith(".config"))).toEqual([
      "strategy.my-plugin.email.config",
    ]);

    // The per-recipient preference read still scales with recipients.
    expect(getIds.filter((id) => id.startsWith("user-pref.")).toSorted()).toEqual([
      "user-pref.user-1.my-plugin.email",
      "user-pref.user-2.my-plugin.email",
    ]);
  });

  it("applies each recipient's own preference: a user who disabled the channel is skipped while config is still read once", async () => {
    const { result, getIds, sends, send } = await dispatchTwoFollowers({
      prefByUser: { "user-1": { enabled: true }, "user-2": { enabled: false } },
    });
    // Both recipients get the in-app notification row.
    expect(result.notifiedCount).toBe(2);

    await waitFor(
      () => getIds.filter((id) => id.startsWith("user-pref.")).length === 2,
    );
    expect(send.mock.calls.length).toBe(1);
    expect(sends).toEqual([{ contact: "user-1@example.com" }]);

    expect(getIds.filter((id) => id.endsWith(".meta"))).toEqual([
      "strategy.my-plugin.email.meta",
    ]);
    expect(getIds.filter((id) => id.endsWith(".config"))).toEqual([
      "strategy.my-plugin.email.config",
    ]);
  });
});

// ---------------------------------------------------------------------------
// sendTransactional · strategy fallback
// ---------------------------------------------------------------------------

interface FakeStrategySpec {
  qualifiedId: string;
  send: NotificationStrategy<unknown, unknown, unknown>["send"];
}

/**
 * Build a fake strategy registry that returns the provided strategies
 * verbatim from `getStrategies()` and looks them up by `qualifiedId` on
 * `getStrategy()`. The shape mirrors `NotificationStrategyRegistry`
 * just enough for `sendTransactional` to call into it.
 */
function makeStrategyRegistry(
  strategies: FakeStrategySpec[],
): NotificationStrategyRegistry {
  // Each strategy carries a minimal shape: `contactResolution`
  // (auth-email so contact resolves trivially from the user's email),
  // a no-op config schema, and the `send` mock the test cares about.
  const fullStrategies = strategies.map((s) => ({
    qualifiedId: s.qualifiedId,
    ownerPluginId: s.qualifiedId.split(".")[0],
    displayName: s.qualifiedId,
    description: "",
    contactResolution: { type: "auth-email" as const },
    config: { version: 1, schema: { parse: (v: unknown) => v } },
    send: s.send,
  }));

  return {
    getStrategies: mock(() => fullStrategies),
    getStrategy: mock(({ qualifiedId: id }: { qualifiedId: string }) =>
      fullStrategies.find((s) => s.qualifiedId === id),
    ),
    register: mock(),
  } as unknown as NotificationStrategyRegistry;
}

/**
 * Strategy-service double that reports every strategy as enabled,
 * always returns a non-null strategyConfig (so the
 * "Strategy not configured" early-return doesn't fire), and returns
 * no per-user preference (so contact resolution falls back to the
 * user's email).
 */
function makeReadyStrategyService(): unknown {
  return {
    getStrategyMeta: async () => ({ enabled: true }),
    getStrategyConfig: async () => ({ /* opaque config */ }),
    getLayoutConfig: async () => undefined,
    getUserPreference: async () => null,
  };
}

function buildRouterForSendTransactional({
  db,
  strategies,
  unreadable,
}: {
  db: unknown;
  strategies: FakeStrategySpec[];
  /** The strategy whose stored settings cannot be read. */
  unreadable?: string;
}): ReturnType<typeof createNotificationRouter> {
  // We use a partial mock for the strategy service by replacing the
  // factory's output: the router's `createStrategyService` reads from
  // `db` + `configService` + `strategyRegistry`. Instead of replacing
  // those, we override the produced service via the prototype escape
  // hatch the test for `delivery-attempts` already uses (passing a
  // pre-built no-op db). To keep this self-contained, we attach the
  // ready service onto the router by monkey-patching strategyService
  // resolution: we use a custom configService that returns the canned
  // values - simpler than replacing strategyService directly.
  //
  // In practice the call paths in `sendTransactional` are:
  //   strategyService.getStrategyMeta -> reads `configService.get`
  //   strategyService.getStrategyConfig -> reads `configService.get`
  //   strategyService.getUserPreference -> reads `configService.get`
  //   strategyService.getLayoutConfig -> reads `configService.get`
  //
  // We provide a configService mock that returns the values keyed by
  // id pattern (`strategy.<id>.meta` -> { enabled: true }, etc.).
  const read = (id: string) => {
    if (unreadable && id.includes(unreadable)) throw new Error("cannot decrypt");
    if (id.endsWith(".meta")) return { enabled: true };
    if (id.endsWith(".layoutConfig")) return undefined;
    if (id.includes("user-pref.")) return null;
    // strategy config (`strategy.<id>.config`)
    return { opaque: true };
  };
  const configService = {
    get: mock(async ({ id }: { id: string }) => read(id)),
    getMany: mock(
      async ({ entries }: { entries: ReadonlyArray<{ id: string }> }) =>
        new Map(
          entries.flatMap(({ id }) => {
            const value = read(id);
            return value === undefined || value === null ? [] : [[id, value]];
          }),
        ),
    ),
    set: mock(async () => {}),
  };

  return createNotificationRouter({
    database: db as never,
    verification: {} as never,
    configService: configService as never,
    signalService: makeSignalService() as never,
    strategyRegistry: makeStrategyRegistry(strategies),
    rpcApi: {
      forPlugin: () => ({
        getUserById: async () => ({
          id: "user-1",
          email: "user@example.com",
          name: "Test User",
        }),
      }),
    } as never,
    logger: makeLogger() as never,
    cache: passthroughCache,
  });
}

describe("notification router · sendTransactional (strategy fallback)", () => {
  // sendTransactional is `userType: "service"`.
  const serviceCaller = {
    type: "service" as const,
    id: "service-caller",
    pluginId: "any-plugin",
    accessRules: ["*"],
  };

  it("returns success when the primary strategy delivers and does not invoke later strategies as fallbacks", async () => {
    const secondaryCalls = mock(async () => ({ ok: true }));
    const primaryCalls = mock(async () => ({ ok: true }));

    const router = buildRouterForSendTransactional({
      db: {} as unknown,
      strategies: [
        { qualifiedId: "primary.send", send: primaryCalls },
        { qualifiedId: "secondary.send", send: secondaryCalls },
      ],
    });

    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user: serviceCaller,
    });

    const result = await call(
      router.sendTransactional,
      {
        userId: "user-1",
        notification: {
          title: "Hello",
          body: "World",
        },
      },
      { context },
    );

    // sendTransactional intentionally fans out to ALL enabled
    // strategies (it's not a primary-then-fallback semantic). Both
    // succeed, so the deliveredCount counts both.
    expect(result.deliveredCount).toBe(2);
    expect(result.results).toHaveLength(2);
    expect(result.results.every((r) => r.success)).toBe(true);
    expect(primaryCalls).toHaveBeenCalledTimes(1);
    expect(secondaryCalls).toHaveBeenCalledTimes(1);
  });

  it("continues to the next strategy when one throws and persists the failure as a per-strategy result", async () => {
    // This is the key fallback assertion: if the first strategy
    // throws, the dispatch loop's try/catch must convert it into a
    // `ok: false` result and KEEP going to the next strategy.
    const throwingPrimary = mock(async () => {
      throw new Error("primary blew up");
    });
    const workingSecondary = mock(async () => ({ ok: true }));

    const router = buildRouterForSendTransactional({
      db: {} as unknown,
      strategies: [
        { qualifiedId: "primary.send", send: throwingPrimary },
        { qualifiedId: "secondary.send", send: workingSecondary },
      ],
    });

    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user: serviceCaller,
    });

    const result = await call(
      router.sendTransactional,
      {
        userId: "user-1",
        notification: {
          title: "Hello",
          body: "World",
        },
      },
      { context },
    );

    // Primary failed but secondary recovered - exactly one delivery.
    expect(result.deliveredCount).toBe(1);
    expect(result.results).toHaveLength(2);

    const primaryResult = result.results.find(
      (r) => r.strategyId === "primary.send",
    );
    const secondaryResult = result.results.find(
      (r) => r.strategyId === "secondary.send",
    );

    expect(primaryResult).toBeDefined();
    expect(primaryResult?.success).toBe(false);
    expect(primaryResult?.error).toBe("primary blew up");

    expect(secondaryResult).toBeDefined();
    expect(secondaryResult?.success).toBe(true);

    // Both `send` calls fired - the throw did NOT short-circuit the
    // loop. That's the whole point.
    expect(throwingPrimary).toHaveBeenCalledTimes(1);
    expect(workingSecondary).toHaveBeenCalledTimes(1);
  });
});

describe("notification router · sendTransactional (account mail)", () => {
  it("is for services only", async () => {
    const send = mock(async () => ({ ok: true }));
    const router = buildRouterForSendTransactional({
      db: {},
      strategies: [{ qualifiedId: "primary.send", send }],
    });
    await expectOrpcError(
      call(
        router.sendTransactional,
        {
          userId: "user-1",
          delivery: "account",
          notification: { title: "Hello", body: "World" },
        },
        {
          context: createMockRpcContext({
            pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
            user: { type: "user", id: "u", accessRules: ["*"] },
          }),
        },
      ),
      "FORBIDDEN",
    );
    expect(send).not.toHaveBeenCalled();
  });
});

describe("notification router · sendRawEmail (raw address)", () => {
  const serviceCaller = {
    type: "service" as const,
    id: "service-caller",
    pluginId: "any-plugin",
    accessRules: ["*"],
  };

  it("delivers to the raw address via email strategies with a mandatory unsubscribe link", async () => {
    let captured: { contact?: string; body?: string; action?: unknown } = {};
    const send = mock(
      async (ctx: {
        contact: string;
        notification: { body?: string; action?: unknown };
      }) => {
        captured = {
          contact: ctx.contact,
          body: ctx.notification.body,
          action: ctx.notification.action,
        };
        return { ok: true };
      },
    );

    const router = buildRouterForSendTransactional({
      db: {} as unknown,
      strategies: [{ qualifiedId: "notification-smtp.smtp", send }],
    });

    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user: serviceCaller,
    });

    const result = await call(
      router.sendRawEmail,
      {
        to: "anon@example.com",
        subject: "Status update",
        body: "Something happened.",
        unsubscribeUrl: "https://status.example.com/statuspage/view/x?unsubscribe=tok",
      },
      { context },
    );

    expect(result.deliveredCount).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    // Raw address is passed straight through as the contact (no account lookup).
    expect(captured.contact).toBe("anon@example.com");
    // Mandatory unsubscribe link is in the body AND as the action.
    expect(captured.body).toContain(
      "https://status.example.com/statuspage/view/x?unsubscribe=tok",
    );
    expect(captured.action).toEqual({
      label: "Unsubscribe",
      url: "https://status.example.com/statuspage/view/x?unsubscribe=tok",
    });
  });

  it("still sends through the other mail server when the settings of one cannot be read", async () => {
    const send = mock(async () => ({ ok: true }));
    const router = buildRouterForSendTransactional({
      db: {} as unknown,
      unreadable: "old.smtp",
      strategies: [
        { qualifiedId: "old.smtp", send },
        { qualifiedId: "new.smtp", send },
      ],
    });
    const result = await call(
      router.sendRawEmail,
      {
        to: "anon@example.com",
        subject: "Status update",
        body: "Something happened.",
        unsubscribeUrl: "https://status.example.com/unsubscribe",
      },
      {
        context: createMockRpcContext({
          pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
          user: serviceCaller,
        }),
      },
    );
    expect(result.deliveredCount).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });
});


// ---------------------------------------------------------------------------
// setFollow / unfollow
// ---------------------------------------------------------------------------

describe("notification router · setFollow / unfollow", () => {
  const user = { type: "user" as const, id: "user-1", accessRules: [] };
  const SATELLITE_TARGET = "satellite.satellite";

  const TARGET_ROWS = [
    { targetTypeId: SYSTEM_TARGET, parentTargetTypeId: GROUP_TARGET, ownerPlugin: "catalog", resourceKind: "System" },
    { targetTypeId: GROUP_TARGET, parentTargetTypeId: null, ownerPlugin: "catalog", resourceKind: "Group" },
    { targetTypeId: SATELLITE_TARGET, parentTargetTypeId: null, ownerPlugin: "satellite", resourceKind: "Satellite" },
  ];

  const followSetting = (
    overrides: Partial<{
      mode: "follow" | "mute";
      alertTypeIds: string[] | null;
      minImportance: "info" | "warning" | "critical";
    }> = {},
  ) => ({
    mode: "follow" as const,
    alertTypeIds: null,
    minImportance: "info" as const,
    ...overrides,
  });

  const setup = ({
    targets = TARGET_ROWS,
    getResourceAccessResolver,
  }: {
    targets?: ReadonlyArray<unknown>;
    getResourceAccessResolver?: Parameters<
      typeof createNotificationRouter
    >[0]["getResourceAccessResolver"];
  } = {}) => {
    const { db, capture } = createTableDb({
      rowsByTable: [
        [schema.notificationTargets, targets],
        [schema.alertTypes, [ALERT_TYPE_ROW]],
      ],
    });
    const router = buildRouterForDispatch({
      db,
      signalService: makeSignalService(),
      getResourceAccessResolver,
    });
    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
      user,
    });
    return { router, context, capture };
  };

  /** A resolver for catalog.system that lets the caller read only `allowed`. */
  const systemResolver =
    (allowed: string[]) =>
    (targetTypeId: string) =>
      targetTypeId === SYSTEM_TARGET
        ? {
            targetTypeIds: [SYSTEM_TARGET],
            filterReadable: async ({
              principals,
              resourceKeys,
            }: {
              principals: readonly NotificationReadPrincipal[];
              resourceKeys: readonly string[];
            }) =>
              new Map(
                principals.map((p) => [
                  principalKey(p),
                  new Set(resourceKeys.filter((k) => allowed.includes(k))),
                ]),
              ),
          }
        : undefined;

  it("answers NOT_FOUND and stores nothing when the caller cannot read the resource", async () => {
    const { router, context, capture } = setup({
      getResourceAccessResolver: systemResolver(["system-2"]),
    });
    await expectOrpcError(
      call(
        router.setFollow,
        { targetTypeId: SYSTEM_TARGET, resourceKey: "system-1", setting: followSetting() },
        { context },
      ),
      "NOT_FOUND",
    );
    expect(capture.inserts).toHaveLength(0);
  });

  it("answers NOT_FOUND when the resolver fails (fails closed)", async () => {
    const { router, context, capture } = setup({
      getResourceAccessResolver: () => ({
        targetTypeIds: [SYSTEM_TARGET],
        filterReadable: async () => {
          throw new Error("auth down");
        },
      }),
    });
    await expectOrpcError(
      call(
        router.setFollow,
        { targetTypeId: SYSTEM_TARGET, resourceKey: "system-1", setting: followSetting() },
        { context },
      ),
      "NOT_FOUND",
    );
    expect(capture.inserts).toHaveLength(0);
  });

  it("answers NOT_FOUND for a target type that is not registered", async () => {
    const { router, context, capture } = setup({ targets: [] });
    await expectOrpcError(
      call(
        router.setFollow,
        { targetTypeId: "nope.thing", resourceKey: "x", setting: followSetting() },
        { context },
      ),
      "NOT_FOUND",
    );
    expect(capture.inserts).toHaveLength(0);
  });

  it("stores a follow on a resource the caller can read", async () => {
    const { router, context, capture } = setup({
      getResourceAccessResolver: systemResolver(["system-1"]),
    });
    await call(
      router.setFollow,
      {
        targetTypeId: SYSTEM_TARGET,
        resourceKey: "system-1",
        setting: followSetting({
          alertTypeIds: [ALERT_TYPE_ROW.alertTypeId, ALERT_TYPE_ROW.alertTypeId],
          minImportance: "warning",
        }),
        label: "API",
      },
      { context },
    );
    const [insert] = insertsInto(capture, schema.notificationFollows);
    expect(insert?.rows).toEqual([
      expect.objectContaining({
        userId: "user-1",
        targetTypeId: SYSTEM_TARGET,
        resourceKey: "system-1",
        mode: "follow",
        // Duplicates collapse.
        alertTypeIds: [ALERT_TYPE_ROW.alertTypeId],
        minImportance: "warning",
        label: "API",
      }),
    ]);
    // Upsert: a second setFollow replaces the earlier setting.
    expect(insert?.onConflictDoUpdate?.set).toMatchObject({
      mode: "follow",
      label: "API",
    });
  });

  it("keeps the stored label when a re-follow omits it", async () => {
    const { router, context, capture } = setup();
    await call(
      router.setFollow,
      { targetTypeId: SYSTEM_TARGET, resourceKey: "system-1", setting: followSetting() },
      { context },
    );
    const [insert] = insertsInto(capture, schema.notificationFollows);
    expect(insert?.rows[0]?.label).toBeNull();
    expect(insert?.onConflictDoUpdate?.set.label).toBeUndefined();
  });

  it("stores a follow on an ancestor type of the alert type's target (a group)", async () => {
    const { router, context, capture } = setup();
    await call(
      router.setFollow,
      {
        targetTypeId: GROUP_TARGET,
        resourceKey: "group-1",
        setting: followSetting({ alertTypeIds: [ALERT_TYPE_ROW.alertTypeId] }),
      },
      { context },
    );
    expect(insertsInto(capture, schema.notificationFollows)).toHaveLength(1);
  });

  it("answers BAD_REQUEST for an alert type that cannot be followed on the target", async () => {
    const { router, context, capture } = setup();
    // The alert type is about catalog.system; a satellite is not on its path.
    const error = await expectOrpcError(
      call(
        router.setFollow,
        {
          targetTypeId: SATELLITE_TARGET,
          resourceKey: "sat-1",
          setting: followSetting({ alertTypeIds: [ALERT_TYPE_ROW.alertTypeId] }),
        },
        { context },
      ),
      "BAD_REQUEST",
    );
    expect(error.message).toContain(ALERT_TYPE_ROW.alertTypeId);
    expect(capture.inserts).toHaveLength(0);
  });

  it("answers BAD_REQUEST for an unknown alert type", async () => {
    const { router, context } = setup();
    const error = await expectOrpcError(
      call(
        router.setFollow,
        {
          targetTypeId: SYSTEM_TARGET,
          resourceKey: "system-1",
          setting: followSetting({ alertTypeIds: ["ghost.alerts"] }),
        },
        { context },
      ),
      "BAD_REQUEST",
    );
    expect(error.message).toContain("ghost.alerts");
  });

  it("lets anyone follow everything without a registered target or resolver check", async () => {
    const filterReadable = mock(async () => new Map<string, Set<string>>());
    const { router, context, capture } = setup({
      targets: [],
      getResourceAccessResolver: () => ({
        targetTypeIds: ["notification.everything"],
        filterReadable,
      }),
    });
    await call(
      router.setFollow,
      {
        targetTypeId: "notification.everything",
        resourceKey: "all",
        setting: followSetting({ alertTypeIds: [ALERT_TYPE_ROW.alertTypeId] }),
      },
      { context },
    );
    expect(filterReadable).not.toHaveBeenCalled();
    expect(insertsInto(capture, schema.notificationFollows)[0]?.rows).toEqual([
      expect.objectContaining({
        targetTypeId: "notification.everything",
        resourceKey: "all",
      }),
    ]);
  });

  it("stores a mute", async () => {
    const { router, context, capture } = setup();
    await call(
      router.setFollow,
      {
        targetTypeId: SYSTEM_TARGET,
        resourceKey: "system-1",
        setting: followSetting({ mode: "mute" }),
      },
      { context },
    );
    expect(insertsInto(capture, schema.notificationFollows)[0]?.rows[0]).toMatchObject({
      mode: "mute",
      alertTypeIds: null,
    });
  });

  it("unfollow deletes only the caller's own row on that resource", async () => {
    const { router, context, capture } = setup();
    await call(
      router.unfollow,
      { targetTypeId: SYSTEM_TARGET, resourceKey: "system-1" },
      { context },
    );
    expect(capture.deletes).toHaveLength(1);
    const [deletion] = capture.deletes;
    expect(deletion?.table).toBe(schema.notificationFollows);
    expect(deletion?.where).toHaveLength(1);
    // Render the WHERE clause: it is scoped to the caller AND the resource.
    const condition = deletion?.where[0];
    if (!(condition instanceof SQL)) throw new Error("expected a SQL condition");
    const rendered = new PgDialect().sqlToQuery(condition);
    expect(rendered.sql).toContain('"user_id" = $1');
    expect(rendered.params).toEqual(["user-1", SYSTEM_TARGET, "system-1"]);
    expect(capture.inserts).toHaveLength(0);
  });
});
