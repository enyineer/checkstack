import { markdownMessageFormat } from "@checkstack/notification-backend-api";
import { defineNotificationStrategy, type ErasedNotificationSendContext, type NotificationDeliveryResult, type NotificationStrategyRegistry, type RegisteredNotificationStrategy, principalKey, type NotificationResourceAccessResolver } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  type SafeDatabase,
  type VerificationService,
} from "@checkstack/backend-api";
import { createMemoryConfig, createMockLogger } from "@checkstack/test-utils-backend";
import {
  DEFAULT_TEAM_CHANNEL_SCHEDULE,
  TEAM_CHANNEL_SENDS_PER_MINUTE,
} from "@checkstack/notification-common";
import * as schema from "./schema";
import type { StrategyService } from "./strategy-service";
import {
  addressFingerprint,
  createTeamChannelService,
  scheduleColumns,
  scheduleOfRow,
  teamChannelAddressConfigId,
  teamChannelIdOfRecipient,
  teamChannelRecipient,
  urlsIn,
  type TeamChannelAuthClient,
} from "./team-channels";
import type { NewHeldItem, HeldItem } from "./delivery-stores";
import type { EnqueueDeliveryRetry } from "./delivery-retry";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";
import { secret, SECRET_CLEAR_SENTINEL, Versioned } from "@checkstack/common";

// ─── Fakes ──────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;

/**
 * A table-aware fake of the drizzle calls the service makes. SELECT returns
 * the rows seeded for the table (filters are SQL and not evaluated here: the
 * seed holds what the WHERE would return); INSERT/UPDATE are recorded.
 */
function fakeDb({
  rows,
  changedMeanwhile,
}: {
  rows: Map<unknown, Row[]>;
  changedMeanwhile: boolean;
}) {
  const inserted: Array<{ table: unknown; values: Row }> = [];
  const updated: Array<{ table: unknown; set: Row }> = [];
  const claimed = new Set<string>();
  const thenable = (value: Row[]) =>
    Object.assign(Promise.resolve(value), {
      limit: () => Promise.resolve(value),
      orderBy: () => Promise.resolve(value),
    });
  const db: Record<string, unknown> = {
    select: () => ({
      from: (table: unknown) => {
        const value = rows.get(table) ?? [];
        return Object.assign(thenable(value), {
          where: () => Object.assign(thenable(value), { groupBy: () => Promise.resolve(value) }),
        });
      },
    }),
    insert: (table: unknown) => ({
      values: (values: Row) => {
        inserted.push({ table, values });
        const result = (): Row[] => {
          if (table !== schema.notificationTeamDeliveries) return [{ ...values, id: "new-id" }];
          const key = `${String(values.teamChannelId)}|${String(values.idempotencyKey)}`;
          if (values.idempotencyKey !== null && claimed.has(key)) return [];
          claimed.add(key);
          return [{ id: `delivery-${claimed.size}` }];
        };
        return {
          returning: () => Promise.resolve(result()),
          onConflictDoNothing: () => ({ returning: () => Promise.resolve(result()) }),
          onConflictDoUpdate: () => Promise.resolve(),
        };
      },
    }),
    update: (table: unknown) => ({
      set: (set: Row) => ({
        where: () => {
          updated.push({ table, set });
          // An update that reads back is a conditional one: it finds the seed.
          if (table === schema.notificationTeamDeliveries) {
            return Object.assign(Promise.resolve(), {
              returning: () => Promise.resolve(rows.get(table) ?? []),
            });
          }
          const current = (rows.get(table) ?? [])[0] ?? {};
          return Object.assign(Promise.resolve(), {
            returning: () =>
              Promise.resolve(changedMeanwhile ? [] : [{ ...current, ...set }]),
          });
        },
      }),
    }),
    delete: () => ({ where: () => Promise.resolve() }),
    transaction: (run: (tx: unknown) => Promise<unknown>) => run(db),
  };
  return {
    database: db as unknown as SafeDatabase<typeof schema>,
    inserted,
    updated,
  };
}

type ListMode = "none" | "off" | "on" | "throws";

function hookStrategy({
  sent,
  digestsSent,
  listMode = "none",
  secretAddress = false,
  sendResult = () => ({ ok: true, threadRoot: { externalId: "root-1" } }),
}: {
  sent: ErasedNotificationSendContext[];
  digestsSent: string[][];
  listMode?: ListMode;
  /** The address is a secret webhook URL or a plain channel id (like Slack). */
  secretAddress?: boolean;
  sendResult?: (call: number) => NotificationDeliveryResult;
}) {
  const erased = defineNotificationStrategy({
    id: "hook",
    label: "Hook",
    description: "Test hook",
    messageFormat: markdownMessageFormat,
    capabilities: { team: true, digest: true, interactions: true },
    config: new Versioned({ version: 1, schema: z.object({}) }),
    contactResolution: { type: "auth-email" },
    team: {
      address: new Versioned({
        version: 1,
        schema: z.object({
          url: secretAddress ? secret().url().optional() : z.string().url(),
          channel: z.string().optional(),
        }),
      }),
      describe: ({ address }) => address.channel ?? new URL(address.url ?? "").host,
      toRecipient: ({ address }) => ({
        contact: address.url ?? address.channel ?? "",
        userConfig: undefined,
      }),
      ...(listMode === "none"
        ? {}
        : {
            canList: () => listMode !== "off",
            list: async ({ query }: { query: string }) => {
              if (listMode === "throws") throw new Error("missing_scope");
              return [{ address: { url: `https://hooks.example/${query}` }, label: `#${query}` }];
            },
          }),
    },
    async send(context) {
      sent.push(context as unknown as ErasedNotificationSendContext);
      return sendResult(sent.length);
    },
    async sendDigest(context) {
      digestsSent.push(context.digest.items.map((item) => item.title));
      return { ok: true };
    },
    interactions: {
      handle: async () => ({
        kind: "respond",
        response: { status: 200, body: "" },
      }),
      isEnabled: () => true,
    },
  });
  const registered: RegisteredNotificationStrategy = {
    ...erased,
    qualifiedId: "test.hook",
    ownerPluginId: "test",
    accessRuleId: "test.strategy.hook.use",
  };
  return registered;
}

async function setup({
  enabled = true,
  rows = new Map<unknown, Row[]>(),
  teamReadable = { t1: ["sys-a"] } as Record<string, string[]>,
  vouched = [] as string[],
  confirmResult,
  clock = new Date("2026-12-01T12:00:00Z"),
  listMode,
  sendResult,
  unreadable = false,
  changedMeanwhile = false,
  secretAddress,
}: {
  secretAddress?: boolean;
  /** The channel's settings cannot be read. */
  unreadable?: boolean;
  /** The row changes between the read and the conditional update. */
  changedMeanwhile?: boolean;
  sendResult?: (call: number) => NotificationDeliveryResult;
  listMode?: ListMode;
  clock?: Date;
  enabled?: boolean;
  rows?: Map<unknown, Row[]>;
  teamReadable?: Record<string, string[]>;
  vouched?: string[];
  confirmResult?: Awaited<ReturnType<VerificationService["confirm"]>>;
} = {}) {
  const sent: ErasedNotificationSendContext[] = [];
  const digestsSent: string[][] = [];
  const strategy = hookStrategy({ sent, digestsSent, listMode, sendResult, secretAddress });
  const registry = {
    getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) => (id === strategy.qualifiedId ? strategy : undefined),
    getStrategies: () => [strategy],
  } as unknown as NotificationStrategyRegistry;
  const strategyService = {
    getStrategyMeta: async () => ({ enabled }),
    getStrategySettings: async () =>
      new Map([
        [
          "test.hook",
          { meta: { enabled }, config: {}, layoutConfig: undefined, unreadable },
        ],
      ]),
    getStrategyConfig: async () => ({}),
    getLayoutConfig: async () => undefined,
  } as unknown as StrategyService;
  const issued: Array<Parameters<VerificationService["issue"]>[0]> = [];
  const verification: VerificationService = {
    issue: async (input) => {
      issued.push(input);
      return {
        ok: true,
        challengeId: "ch-1",
        code: "123456",
        expiresAt: new Date(0),
        message: `code 123 456 for ${input.action}`,
      };
    },
    confirm: async () =>
      confirmResult ?? { ok: false, reason: "not-found" },
    inspect: async () => undefined,
  };
  const store = new Map<string, unknown>();
  const cacheScope = {
    provider: {
      get: async <T>({ key }: { key: string }) => store.get(key) as T | undefined,
      set: async ({ key, value }: { key: string; value: unknown }) => {
        store.set(key, value);
      },
    },
  } as unknown as Parameters<typeof createTeamChannelService>[0]["cacheScope"];
  const authClient: TeamChannelAuthClient = {
    isManagerOfTeam: async ({ userId, teamId }) => ({
      isManager: userId === "manager",
      isMember: userId === "manager" || userId === "member",
      teamExists: teamId !== "gone",
      teamName: "Payments",
    }),
    filterTeamsVouchedByManagers: async ({ teamIds }) => ({
      teamIds: teamIds.filter((id) => vouched.includes(id)),
    }),
  };
  const resolver: NotificationResourceAccessResolver = {
    targetTypeIds: ["catalog.system"],
    filterReadable: async ({ principals, resourceKeys }) =>
      new Map(
        principals.map((p) => [
          principalKey(p),
          new Set(
            p.kind === "team"
              ? resourceKeys.filter((k) => teamReadable[p.teamId]?.includes(k))
              : resourceKeys,
          ),
        ]),
      ),
  };
  const db = fakeDb({ rows, changedMeanwhile });
  const retries: Parameters<EnqueueDeliveryRetry>[0][] = [];
  const held: NewHeldItem[] = [];
  const handleParams: Array<Record<string, unknown>> = [];
  const acknowledgeActions = createAcknowledgeActionRegistry();
  acknowledgeActions
    .extensionPoint({ plugin: { pluginId: "triage" } as never })
    .register({
      id: "triage.acknowledge",
      label: "Acknowledge",
      params: new Versioned({ version: 1, schema: z.object({ systemId: z.string() }) }),
      execute: async () => ({ status: "done", message: "ok" }),
    });
  const configService = createMemoryConfig();
  const team = strategy.team;
  if (team) {
    await configService.set({
      id: teamChannelAddressConfigId(channelRow().id),
      config: team.address,
      data: { url: "https://hooks.example/abc" },
    });
  }
  const service = createTeamChannelService({
    configService,
    database: db.database,
    logger: createMockLogger(),
    strategyRegistry: registry,
    strategyService,
    authClient,
    verification,
    cacheScope,
    getResourceAccessResolver: (t) => (t === "catalog.system" ? resolver : undefined),
    digests: {
      insert: async ({ item }) => {
        held.push(item);
      },
    },
    interactions: {
      createActions: async ({ recipients, params }) => {
        handleParams.push(params);
        return new Map(recipients.map((r) => [r.userId, `handle-for-${r.userId}`]));
      },
    },
    acknowledgeActions,
    buildDigest: ({ items }) => ({
      reason: "daily",
      items: items.map((item) => ({
        title: String(item.payload.title),
        importance: item.importance,
        type: "notification" as const,
      })),
      totalCount: items.length,
      importance: "info",
      windowStart: new Date(0).toISOString(),
      windowEnd: new Date(0).toISOString(),
    }),
    enqueueRetry: async (job) => {
      retries.push(job);
    },
    now: () => clock,
    lookupFn: async (host) =>
      host === "internal.example" ? [{ address: "169.254.169.254", family: 4 }] : [{ address: "93.184.216.34", family: 4 }],
  });
  return { service, retries, sent, issued, db, held, handleParams, digestsSent, configService };
}

const manager = { type: "user", id: "manager", accessRules: [], name: "Mia" } as const;
const member = { type: "user", id: "member", accessRules: [] } as const;

function channelRow(overrides: Row = {}) {
  const address = { version: 1, data: { url: "https://hooks.example/abc" } };
  return {
    id: "6f1c1f0e-0000-4000-8000-000000000001",
    teamId: "t1",
    strategyQualifiedId: "test.hook",
    name: "#payments-alerts",
    address,
    enabled: true,
    verifiedAt: new Date(0),
    createdBy: "manager",
    createdAt: new Date(0),
    updatedAt: new Date(0),
    lastDeliveredAt: null,
    lastError: null,
    ...scheduleColumns(DEFAULT_TEAM_CHANNEL_SCHEDULE),
    ...overrides,
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("team channel drafts", () => {
  it("accepts a valid draft and describes it without the secret path", async () => {
    const { service } = await setup();
    const result = await service.validateDraft({
      strategyQualifiedId: "test.hook",
      name: "#payments",
      address: { url: "https://hooks.example/secret-token" },
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.draft.destination).toBe("hooks.example");
  });

  it("lists every issue at once: name, address schema", async () => {
    const { service } = await setup();
    const result = await service.validateDraft({
      strategyQualifiedId: "test.hook",
      name: " ",
      address: { url: "not a url" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.map((i) => i.path).toSorted()).toEqual(["address.url", "name"]);
    }
  });

  it("rejects an unknown strategy and a disabled one", async () => {
    const unknown = await (await setup()).service.validateDraft({
      strategyQualifiedId: "nope.x",
      name: "a",
      address: {},
    });
    expect(unknown.ok).toBe(false);
    const disabled = await (await setup({ enabled: false })).service.validateDraft({
      strategyQualifiedId: "test.hook",
      name: "a",
      address: { url: "https://hooks.example/x" },
    });
    expect(disabled.ok).toBe(false);
  });

  it("blocks an address that resolves to cloud metadata (egress guard)", async () => {
    const result = await (await setup()).service.validateDraft({
      strategyQualifiedId: "test.hook",
      name: "a",
      address: { url: "https://internal.example/hook" },
    });
    expect(result.ok).toBe(false);
  });

  it("urlsIn finds nested URLs", () => {
    expect(urlsIn({ a: "https://x", b: ["http://y", 3], c: { d: "no" } })).toEqual([
      "https://x",
      "http://y",
    ]);
  });
});

describe("a channel whose settings cannot be read", () => {
  it("is left out of the list instead of failing it", async () => {
    expect(await (await setup()).service.listStrategies()).toHaveLength(1);
    const { service } = await setup({ unreadable: true });
    expect(await service.listStrategies()).toEqual([]);
  });
});

describe("team channel authorization", () => {
  it("lets a manager in and keeps a member out", async () => {
    const { service } = await setup();
    await expect(service.authorize({ user: manager, teamId: "t1" })).resolves.toEqual({
      teamName: "Payments",
    });
    await expect(service.authorize({ user: member, teamId: "t1" })).rejects.toThrow(
      /manager of this team/,
    );
    expect(await service.canManage({ user: member, teamId: "t1" })).toBe(false);
  });
});

describe("team channel codes", () => {
  it("sends the code through the strategy to the team address", async () => {
    const { service, sent, issued } = await setup();
    const result = await service.sendCode({
      user: manager,
      row: channelRow({ verifiedAt: null }),
      teamName: "Payments",
    });
    expect(result.status).toBe("sent");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.contact).toBe("https://hooks.example/abc");
    expect(sent[0]?.notification.body).toContain("code 123 456");
    expect(issued[0]?.subject).toBe(`team-channel:${channelRow().id}`);
    expect(issued[0]?.requester.name).toBe("Mia");
  });

  it(`allows ${TEAM_CHANNEL_SENDS_PER_MINUTE} sends per team per minute`, async () => {
    const { service } = await setup();
    const results = [];
    for (let i = 0; i <= TEAM_CHANNEL_SENDS_PER_MINUTE; i++) {
      results.push(
        (await service.sendCode({ user: manager, row: channelRow(), teamName: "P" })).status,
      );
    }
    expect(results.at(-1)).toBe("rate-limited");
    expect(results.filter((s) => s === "sent")).toHaveLength(TEAM_CHANNEL_SENDS_PER_MINUTE);
  });

  it("a code confirms only the address it was sent to", async () => {
    const row = channelRow({ verifiedAt: null });
    const good = await setup({
      confirmResult: {
        ok: true,
        subject: `team-channel:${row.id}`,
        context: { address: addressFingerprint({ url: "https://hooks.example/abc" }) },
      },
    });
    expect(
      await good.service.confirm({ user: manager, row, challengeId: "c", code: "1" }),
    ).toEqual({ ok: true });
    expect(good.db.updated.some((u) => u.set.verifiedAt instanceof Date)).toBe(true);

    const raced = await setup({
      changedMeanwhile: true,
      confirmResult: {
        ok: true,
        subject: `team-channel:${row.id}`,
        context: { address: addressFingerprint({ url: "https://hooks.example/abc" }) },
      },
    });
    expect(
      await raced.service.confirm({ user: manager, row, challengeId: "c", code: "1" }),
    ).toEqual({ ok: false, reason: "not-found" });

    const moved = await setup({
      confirmResult: {
        ok: true,
        subject: `team-channel:${row.id}`,
        context: { address: "an-older-address" },
      },
    });
    expect(
      await moved.service.confirm({ user: manager, row, challengeId: "c", code: "1" }),
    ).toEqual({ ok: false, reason: "not-found" });
  });
});

describe("team channel delivery", () => {
  const follow = {
    teamId: "t1",
    targetTypeId: "catalog.system",
    resourceKey: "sys-a",
    mode: "follow",
    alertTypeIds: null,
    minImportance: "info",
    environmentIds: null,
    includeUnscoped: true,
  };
  const payload = { title: "Down", importance: "critical", type: "notification" } as const;

  it("delivers to the verified channel of a team that can read the system, once per idempotency key", async () => {
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamFollows, [follow]],
      [schema.notificationTeamChannels, [channelRow()]],
    ]);
    const { service, sent } = await setup({ rows });
    const args = {
      alertTypeId: "healthcheck.status",
      readRuleIds: [],
      about: [{ targetTypeId: "catalog.system", resourceKey: "sys-a" }],
      importance: "critical" as const,
      environmentId: null,
      idempotencyKey: "evt-1",
      raisedAt: new Date(),
      payload,
    };
    expect(await service.dispatch(args)).toEqual({ deliveredChannels: 1, failedChannels: 0 });
    expect(sent[0]?.user.userId).toBe("team:t1");
    expect(await service.dispatch(args)).toEqual({ deliveredChannels: 0, failedChannels: 0 });
    expect(sent).toHaveLength(1);
  });

  it("passes the thread key so channels that update one entry in place (Backstage scope) can key it", async () => {
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamFollows, [follow]],
      [schema.notificationTeamChannels, [channelRow()]],
    ]);
    const { service, sent } = await setup({ rows });
    await service.dispatch({
      alertTypeId: "healthcheck.status",
      readRuleIds: [],
      about: [{ targetTypeId: "catalog.system", resourceKey: "sys-a" }],
      importance: "critical",
      environmentId: null,
      idempotencyKey: undefined,
      raisedAt: new Date(),
      payload: { ...payload, alertType: "healthcheck.status" },
      thread: { key: "healthcheck.status.sys-a", event: "start" },
    });
    expect(sent[0]?.notification.thread?.key).toBe("healthcheck.status.sys-a");
    expect(sent[0]?.notification.alertType).toBe("healthcheck.status");
  });

  it("sends a retryable failure again, and drops it once the channel is off", async () => {
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamFollows, [follow]],
      [schema.notificationTeamChannels, [channelRow()]],
    ]);
    const { service, sent, retries } = await setup({
      rows,
      sendResult: (call) =>
        call === 2 ? { ok: true } : { ok: false, failure: "retryable", error: "503" },
    });
    const args = {
      alertTypeId: "healthcheck.status",
      readRuleIds: [],
      about: [{ targetTypeId: "catalog.system", resourceKey: "sys-a" }],
      importance: "critical" as const,
      environmentId: null,
      idempotencyKey: undefined,
      raisedAt: new Date(),
      payload,
    };
    expect(await service.dispatch(args)).toEqual({ deliveredChannels: 0, failedChannels: 0 });
    const retry = retries.shift();
    expect(retry?.delaySeconds).toBe(15);
    if (retry?.data.kind !== "team-channel") throw new Error("expected a team retry");
    expect(JSON.stringify(retry.data)).not.toContain("hooks.example");
    await service.retryDelivery({ data: retry.data });
    expect(sent).toHaveLength(2);
    expect(retries).toEqual([]);

    rows.set(schema.notificationTeamChannels, [channelRow({ enabled: false })]);
    await service.retryDelivery({ data: retry.data });
    expect(sent).toHaveLength(2);
  });

  it("sends nothing when the team cannot read the system", async () => {
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamFollows, [follow]],
      [schema.notificationTeamChannels, [channelRow()]],
    ]);
    const { service, sent } = await setup({ rows, teamReadable: { t1: [] } });
    await service.dispatch({
      alertTypeId: "healthcheck.status",
      readRuleIds: [],
      about: [{ targetTypeId: "catalog.system", resourceKey: "sys-a" }],
      importance: "critical",
      environmentId: null,
      idempotencyKey: undefined,
      raisedAt: new Date(),
      payload,
    });
    expect(sent).toHaveLength(0);
  });

  it("rule-gated kinds need a current manager holding the rule", async () => {
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamFollows, [follow]],
      [schema.notificationTeamChannels, [channelRow()]],
    ]);
    const args = {
      alertTypeId: "anomaly.anomalies",
      readRuleIds: ["anomaly.anomaly_feed.read"],
      about: [{ targetTypeId: "catalog.system", resourceKey: "sys-a" }],
      importance: "warning" as const,
      environmentId: null,
      idempotencyKey: undefined,
      raisedAt: new Date(),
      payload,
    };
    const denied = await setup({ rows, vouched: [] });
    await denied.service.dispatch(args);
    expect(denied.sent).toHaveLength(0);
    const allowed = await setup({ rows, vouched: ["t1"] });
    await allowed.service.dispatch(args);
    expect(allowed.sent).toHaveLength(1);
  });
});

describe("team channel visibility (members read-only)", () => {
  it("names a channel for those who may see it, and nobody else", async () => {
    const row = channelRow();
    const { service } = await setup({
      rows: new Map<unknown, Row[]>([[schema.notificationTeamChannels, [row]]]),
    });
    const id = row.id;
    const stranger = { type: "user", id: "stranger", accessRules: [] } as const;
    for (const user of [member, manager]) {
      expect(await service.getVisible({ user, id })).toMatchObject({ teamId: "t1" });
    }
    expect(await service.getVisible({ user: stranger, id })).toBeNull();
    expect(await service.getVisible({ user: member, id: "not-a-uuid" })).toBeNull();
  });

  it("a member may view but not manage; a stranger may do neither", async () => {
    const { service } = await setup();
    expect(await service.accessOf({ user: member, teamId: "t1" })).toEqual({
      canManage: false,
      canView: true,
    });
    expect(await service.accessOf({ user: manager, teamId: "t1" })).toEqual({
      canManage: true,
      canView: true,
    });
    const stranger = { type: "user", id: "stranger", accessRules: [] } as const;
    expect(await service.accessOf({ user: stranger, teamId: "t1" })).toEqual({
      canManage: false,
      canView: false,
    });
    await expect(service.authorizeView({ user: member, teamId: "t1" })).resolves.toBeUndefined();
    await expect(service.authorizeView({ user: stranger, teamId: "t1" })).rejects.toThrow(
      /members of this team/,
    );
    await expect(service.authorizeView({ user: member, teamId: "gone" })).rejects.toThrow(
      /This team no longer exists/,
    );
  });

  it("lists the schedule, the held count and the redacted address", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamChannels, [row]],
      [schema.notificationDigestItems, [{ userId: teamChannelRecipient(row.id), count: 3 }]],
    ]);
    const { service } = await setup({ rows });
    const [listed] = await service.list({ teamId: "t1" });
    expect(listed?.schedule).toEqual(DEFAULT_TEAM_CHANNEL_SCHEDULE);
    expect(listed?.pendingCount).toBe(3);
    expect(listed?.address).toEqual({ url: "https://hooks.example/abc" });
  });
});

describe("a team channel whose webhook URL is a secret", () => {
  const url = "https://hooks.example/abc";
  const seeded = (overrides: Row = {}) => {
    const row = channelRow(overrides);
    return { row, rows: new Map<unknown, Row[]>([[schema.notificationTeamChannels, [row]]]) };
  };
  const stored = async ({ configService }: Awaited<ReturnType<typeof setup>>) =>
    configService.get({
      id: teamChannelAddressConfigId(channelRow().id),
      config: new Versioned({
        version: 1,
        schema: z.object({ url: z.string().optional(), channel: z.string().optional() }),
      }),
    });

  it("lists it as stored, without its value, also when the row's copy is older", async () => {
    const { rows } = seeded();
    const h = await setup({ rows, secretAddress: true });
    const [listed] = await h.service.list({ teamId: "t1" });
    expect(JSON.stringify(listed)).not.toContain("abc");
    expect(listed?.storedAddressSecretFields).toEqual(["url"]);
    expect(listed?.destination).toBe("hooks.example");
  });

  it("does not show the row's copy when the address cannot be read", async () => {
    const { rows } = seeded();
    const h = await setup({ rows, secretAddress: true });
    await h.configService.delete({ id: teamChannelAddressConfigId(channelRow().id) });
    const [listed] = await h.service.list({ teamId: "t1" });
    expect(JSON.stringify(listed)).not.toContain("abc");
  });

  it("can be renamed by its manager with the URL left blank, without a new code", async () => {
    const { row, rows } = seeded();
    const h = await setup({ rows, secretAddress: true });
    const result = await h.service.update({
      user: manager,
      input: { id: row.id, name: "#renamed", address: { url: "" } },
    });
    expect(result.code).toBeUndefined();
    expect(await stored(h)).toEqual({ url });
  });

  it.each([null, SECRET_CLEAR_SENTINEL])(
    "drops the stored URL when the address moves to a channel (%p)",
    async (removed) => {
      const { row, rows } = seeded();
      const h = await setup({ rows, secretAddress: true });
      const result = await h.service.update({
        user: manager,
        input: { id: row.id, address: { channel: "C1", url: removed } },
      });
      expect(result.code?.status).toBe("sent");
      expect(await stored(h)).toEqual({ channel: "C1" });
    },
  );

  it("tells a new URL from the stored one, which is shown the same way", async () => {
    const { row, rows } = seeded();
    const h = await setup({ rows, secretAddress: true });
    const channel = { id: row.id, strategyQualifiedId: "test.hook" };
    expect(await h.service.isNewAddress({ channel, address: { url } })).toBe(false);
    expect(
      await h.service.isNewAddress({ channel, address: { url: "https://hooks.example/other" } }),
    ).toBe(true);
  });

  it("removes the URL an older release left in the row", async () => {
    const { rows } = seeded();
    const h = await setup({ rows, secretAddress: true });
    await h.service.healStoredAddresses({
      advisoryLock: { tryAcquire: async () => ({ release: async () => {} }) },
    });
    expect(h.db.updated).toEqual([
      { table: schema.notificationTeamChannels, set: { address: { version: 1, data: {} } } },
    ]);
  });

  it("leaves a row without a secret alone", async () => {
    const { rows } = seeded({ address: { version: 1, data: { channel: "C1" } } });
    const h = await setup({ rows, secretAddress: true });
    await h.service.healStoredAddresses({
      advisoryLock: { tryAcquire: async () => ({ release: async () => {} }) },
    });
    expect(h.db.updated).toEqual([]);
  });
});

describe("team channel edit (re-verification like create)", () => {
  it("a changed address is unverified and gets a fresh code", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([[schema.notificationTeamChannels, [row]]]);
    const { service, db, sent, issued } = await setup({ rows });
    const result = await service.update({
      user: manager,
      input: { id: row.id, address: { url: "https://hooks.example/new" } },
    });
    expect(result.code?.status).toBe("sent");
    expect(db.updated.some((u) => u.set.verifiedAt === null)).toBe(true);
    expect(sent.at(-1)?.contact).toBe("https://hooks.example/new");
    expect(issued.at(-1)?.subject).toBe(`team-channel:${row.id}`);
  });

  it("withdraws the proof before the new address is stored, so a failure in between is safe", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([[schema.notificationTeamChannels, [row]]]);
    const { service, db, configService } = await setup({ rows });
    const order: string[] = [];
    configService.set = async () => {
      order.push(db.updated.some((u) => u.set.verifiedAt === null) ? "proof withdrawn" : "still proven");
      throw new Error("connection lost");
    };
    await expect(
      service.update({
        user: manager,
        input: { id: row.id, address: { url: "https://hooks.example/new" } },
      }),
    ).rejects.toThrow("connection lost");
    expect(order).toEqual(["proof withdrawn"]);
  });

  it("a name with control characters changes nothing", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([[schema.notificationTeamChannels, [row]]]);
    const { service, db } = await setup({ rows });
    for (const name of ["ops\u0000", "ops\nalerts"]) {
      await expect(
        service.update({
          user: manager,
          input: { id: row.id, name, address: { url: "https://hooks.example/new" } },
        }),
      ).rejects.toThrow(/control characters/);
    }
    expect(db.updated).toHaveLength(0);
  });

  it("a send that raced a new address does not go to it", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamChannels, [row]],
      [
        schema.notificationTeamFollows,
        [
          {
            teamId: "t1",
            targetTypeId: "catalog.system",
            resourceKey: "sys-a",
            mode: "follow",
            alertTypeIds: null,
            minImportance: "info",
            environmentIds: null,
            includeUnscoped: true,
          },
        ],
      ],
    ]);
    const { service, sent, configService } = await setup({ rows });
    const read = configService.get;
    // The manager saves another address while the alert is on its way.
    configService.get = async (args) => {
      rows.set(schema.notificationTeamChannels, [{ ...row, verifiedAt: null }]);
      return read(args);
    };
    await service.dispatch({
      alertTypeId: "healthcheck.status",
      readRuleIds: [],
      about: [{ targetTypeId: "catalog.system", resourceKey: "sys-a" }],
      importance: "critical",
      environmentId: null,
      idempotencyKey: "evt-race",
      raisedAt: new Date(),
      payload: { title: "Down", importance: "critical", type: "notification" },
    });
    expect(sent).toHaveLength(0);
  });

  it("the same address keeps the verification and sends no code", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([[schema.notificationTeamChannels, [row]]]);
    const { service, db, sent } = await setup({ rows });
    const result = await service.update({
      user: manager,
      input: { id: row.id, address: { url: "https://hooks.example/abc" }, name: "#renamed" },
    });
    expect(result).toEqual({});
    expect(db.updated.some((u) => u.set.verifiedAt === null)).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it("an invalid new address is rejected with the issue", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([[schema.notificationTeamChannels, [row]]]);
    const { service } = await setup({ rows });
    await expect(
      service.update({ user: manager, input: { id: row.id, address: { url: "nope" } } }),
    ).rejects.toThrow(/address.url/);
  });

  it("a member cannot edit", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([[schema.notificationTeamChannels, [row]]]);
    const { service } = await setup({ rows });
    await expect(
      service.update({ user: member, input: { id: row.id, name: "x" } }),
    ).rejects.toThrow(/manager of this team/);
  });

  it("stores a schedule", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([[schema.notificationTeamChannels, [row]]]);
    const { service, db } = await setup({ rows });
    const schedule = {
      mode: "daily" as const,
      dailyAt: "08:30",
      quietHours: { ...DEFAULT_TEAM_CHANNEL_SCHEDULE.quietHours, enabled: true, timeZone: "Europe/Berlin" },
    };
    await service.update({ user: manager, input: { id: row.id, schedule } });
    const set = db.updated.at(-1)?.set ?? {};
    expect(scheduleOfRow({ ...row, ...set } as never)).toEqual(schedule);
  });
});

describe("team channel schedule, digests and Acknowledge", () => {
  const follow = {
    teamId: "t1",
    targetTypeId: "catalog.system",
    resourceKey: "sys-a",
    mode: "follow",
    alertTypeIds: null,
    minImportance: "info",
    environmentIds: null,
    includeUnscoped: true,
  };
  const dispatchArgs = {
    alertTypeId: "healthcheck.status",
    readRuleIds: [],
    about: [{ targetTypeId: "catalog.system", resourceKey: "sys-a" }],
    environmentId: null,
    idempotencyKey: undefined,
    raisedAt: new Date(),
  };

  it("a daily channel holds the alert for its digest instead of sending", async () => {
    const row = channelRow({ deliveryMode: "daily", dailyAt: "09:00" });
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamFollows, [follow]],
      [schema.notificationTeamChannels, [row]],
    ]);
    const { service, sent, held } = await setup({ rows });
    expect(
      await service.dispatch({
        ...dispatchArgs,
        importance: "warning",
        payload: { title: "Slow", importance: "warning", type: "notification" },
      }),
    ).toEqual({ deliveredChannels: 0, failedChannels: 0 });
    expect(sent).toHaveLength(0);
    expect(held).toHaveLength(1);
    expect(held[0]?.userId).toBe(teamChannelRecipient(row.id));
    expect(held[0]?.heldBy).toBe("daily");
    expect(held[0]?.releaseAt.toISOString()).toBe("2026-12-02T09:00:00.000Z");
  });

  it("quiet hours hold non-critical alerts; critical bypasses them", async () => {
    const row = channelRow({
      quietHoursEnabled: true,
      quietStart: "11:00",
      quietEnd: "13:00",
      timeZone: "UTC",
    });
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamFollows, [follow]],
      [schema.notificationTeamChannels, [row]],
    ]);
    const { service, sent, held } = await setup({ rows });
    await service.dispatch({
      ...dispatchArgs,
      importance: "warning",
      payload: { title: "Slow", importance: "warning", type: "notification" },
    });
    expect(held[0]?.heldBy).toBe("quiet-hours");
    expect(held[0]?.releaseAt.toISOString()).toBe("2026-12-01T13:00:00.000Z");
    await service.dispatch({
      ...dispatchArgs,
      importance: "critical",
      payload: { title: "Down", importance: "critical", type: "notification" },
    });
    expect(sent).toHaveLength(1);
  });

  it("attaches an Acknowledge button minted for the channel, not for a person", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamFollows, [follow]],
      [schema.notificationTeamChannels, [row]],
    ]);
    const { service, sent, handleParams } = await setup({ rows });
    await service.dispatch({
      ...dispatchArgs,
      importance: "critical",
      payload: { title: "Down", importance: "critical", type: "notification" },
      acknowledge: { actionId: "triage.acknowledge", params: { systemId: "sys-a" } },
    });
    expect(sent[0]?.notification.interactive?.acknowledge?.actionId).toBe(
      `handle-for-${teamChannelRecipient(row.id)}`,
    );
    expect(handleParams).toEqual([{ systemId: "sys-a" }]);
  });

  it("no button for a resolve message or an unknown action", async () => {
    const row = channelRow();
    const rows = new Map<unknown, Row[]>([
      [schema.notificationTeamFollows, [follow]],
      [schema.notificationTeamChannels, [row]],
    ]);
    const { service, sent } = await setup({ rows });
    await service.dispatch({
      ...dispatchArgs,
      importance: "critical",
      payload: { title: "Up", importance: "critical", type: "notification" },
      thread: { key: "k", event: "resolve" },
      acknowledge: { actionId: "triage.acknowledge", params: { systemId: "sys-a" } },
    });
    await service.dispatch({
      ...dispatchArgs,
      importance: "critical",
      payload: { title: "Down", importance: "critical", type: "notification" },
      acknowledge: { actionId: "nope.action", params: {} },
    });
    expect(sent.map((s) => s.notification.interactive)).toEqual([undefined, undefined]);
  });

  it("delivers a held digest to the channel and drops it for a removed channel", async () => {
    const row = channelRow({ deliveryMode: "daily" });
    const item: HeldItem = {
      id: "h1",
      userId: teamChannelRecipient(row.id),
      strategyQualifiedId: "test.hook",
      notificationId: null,
      payload: { title: "Slow", importance: "warning", type: "notification" },
      importance: "warning",
      heldBy: "daily",
      releaseAt: new Date(0),
      createdAt: new Date(0),
      attempts: 0,
    };
    const present = await setup({ rows: new Map([[schema.notificationTeamChannels, [row]]]) });
    expect(await present.service.deliverDigest({ channelId: row.id, items: [item] })).toEqual({
      outcome: "delivered",
    });
    expect(present.digestsSent).toEqual([["Slow"]]);
    const removed = await setup();
    expect(
      (await removed.service.deliverDigest({ channelId: row.id, items: [item] })).outcome,
    ).toBe("dropped");
  });

  it("recipient ids round-trip and never collide with a user id", () => {
    expect(teamChannelIdOfRecipient(teamChannelRecipient("abc"))).toBe("abc");
    expect(teamChannelIdOfRecipient("user-123")).toBeUndefined();
  });
});

describe("team destination picker (strategy list)", () => {
  it("offers search only when the strategy can list with its config", async () => {
    const on = await (await setup({ listMode: "on" })).service.listStrategies();
    const off = await (await setup({ listMode: "off" })).service.listStrategies();
    const none = await (await setup({ listMode: "none" })).service.listStrategies();
    expect([on[0]?.supportsSearch, off[0]?.supportsSearch, none[0]?.supportsSearch]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("searches, and a failing list is an empty picker, not an error", async () => {
    const on = await setup({ listMode: "on" });
    expect(await on.service.search({ strategyQualifiedId: "test.hook", query: "pay" })).toEqual([
      { address: { url: "https://hooks.example/pay" }, label: "#pay", description: undefined },
    ]);
    const off = await setup({ listMode: "off" });
    expect(await off.service.search({ strategyQualifiedId: "test.hook", query: "pay" })).toEqual([]);
    const broken = await setup({ listMode: "throws" });
    expect(await broken.service.search({ strategyQualifiedId: "test.hook", query: "pay" })).toEqual(
      [],
    );
  });

  it("read-only callers get no stored address", async () => {
    const rows = new Map<unknown, Row[]>([[schema.notificationTeamChannels, [channelRow()]]]);
    const { service } = await setup({ rows });
    const [listed] = await service.list({ teamId: "t1", includeAddress: false });
    expect(listed?.address).toEqual({});
  });
});

describe("times in a team channel's message", () => {
  it("are written in the channel's own time zone, which is named", async () => {
    const rows = new Map<unknown, Row[]>([
      [
        schema.notificationTeamFollows,
        [
          {
            teamId: "t1",
            targetTypeId: "catalog.system",
            resourceKey: "sys-a",
            mode: "follow",
            alertTypeIds: null,
            minImportance: "info",
            environmentIds: null,
            includeUnscoped: true,
          },
        ],
      ],
      [schema.notificationTeamChannels, [channelRow({ timeZone: "America/New_York" })]],
    ]);
    const { service, sent } = await setup({ rows });
    await service.dispatch({
      alertTypeId: "maintenance.updates",
      readRuleIds: [],
      about: [{ targetTypeId: "catalog.system", resourceKey: "sys-a" }],
      importance: "critical",
      environmentId: null,
      idempotencyKey: undefined,
      raisedAt: new Date(),
      details: {
        times: [
          { label: "When", start: "2020-12-22T13:00:00.000Z", end: "2020-12-22T14:00:00.000Z" },
        ],
      },
      payload: { title: "Planned", body: "Scheduled.", importance: "critical", type: "notification" },
    });
    expect(sent[0]?.notification.body).toBe(
      "Scheduled.\n\n**When:** Dec 22, 2020, 8:00 AM to 9:00 AM (America/New_York)",
    );
  });
});
