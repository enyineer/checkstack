import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  Versioned,
  defineNotificationStrategy,
  type ErasedNotificationSendContext,
  type NotificationStrategyRegistry,
  type RegisteredNotificationStrategy,
  type SafeDatabase,
  type VerificationService,
} from "@checkstack/backend-api";
import { createMemoryConfig, createMockLogger } from "@checkstack/test-utils-backend";
import { TEAM_CHANNEL_SENDS_PER_MINUTE } from "@checkstack/notification-common";
import * as schema from "./schema";
import type { StrategyService } from "./strategy-service";
import {
  addressFingerprint,
  createTeamChannelService,
  teamChannelAddressConfigId,
  urlsIn,
  type TeamChannelAuthClient,
} from "./team-channels";
import { principalKey, type NotificationResourceAccessResolver } from "./resource-access";

// ─── Fakes ──────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;

/**
 * A table-aware fake of the drizzle calls the service makes. SELECT returns
 * the rows seeded for the table (filters are SQL and not evaluated here: the
 * seed holds what the WHERE would return); INSERT/UPDATE are recorded.
 */
function fakeDb({ rows }: { rows: Map<unknown, Row[]> }) {
  const inserted: Array<{ table: unknown; values: Row }> = [];
  const updated: Array<{ table: unknown; set: Row }> = [];
  const claimed = new Set<string>();
  const thenable = (value: Row[]) =>
    Object.assign(Promise.resolve(value), {
      limit: () => Promise.resolve(value),
      orderBy: () => Promise.resolve(value),
    });
  const db = {
    select: () => ({
      from: (table: unknown) => {
        const value = rows.get(table) ?? [];
        return Object.assign(thenable(value), { where: () => thenable(value) });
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
          return Promise.resolve();
        },
      }),
    }),
    delete: () => ({ where: () => Promise.resolve() }),
  };
  return {
    database: db as unknown as SafeDatabase<typeof schema>,
    inserted,
    updated,
  };
}

function hookStrategy({ sent }: { sent: ErasedNotificationSendContext[] }) {
  const erased = defineNotificationStrategy({
    id: "hook",
    label: "Hook",
    description: "Test hook",
    config: new Versioned({ version: 1, schema: z.object({}) }),
    contactResolution: { type: "auth-email" },
    team: {
      address: new Versioned({
        version: 1,
        schema: z.object({ url: z.string().url() }),
      }),
      describe: ({ address }) => new URL(address.url).host,
      toRecipient: ({ address }) => ({ contact: address.url, userConfig: undefined }),
    },
    async send(context) {
      sent.push(context as unknown as ErasedNotificationSendContext);
      return { success: true, threadRoot: { externalId: "root-1" } };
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
}: {
  enabled?: boolean;
  rows?: Map<unknown, Row[]>;
  teamReadable?: Record<string, string[]>;
  vouched?: string[];
  confirmResult?: Awaited<ReturnType<VerificationService["confirm"]>>;
} = {}) {
  const sent: ErasedNotificationSendContext[] = [];
  const strategy = hookStrategy({ sent });
  const registry = {
    getStrategy: (id: string) => (id === strategy.qualifiedId ? strategy : undefined),
    getStrategies: () => [strategy],
  } as unknown as NotificationStrategyRegistry;
  const strategyService = {
    getStrategyMeta: async () => ({ enabled }),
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
      get: async <T>(key: string) => store.get(key) as T | undefined,
      set: async (key: string, value: unknown) => {
        store.set(key, value);
      },
    },
  } as unknown as Parameters<typeof createTeamChannelService>[0]["cacheScope"];
  const authClient: TeamChannelAuthClient = {
    isManagerOfTeam: async ({ userId, teamId }) => ({
      isManager: userId === "manager",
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
  const db = fakeDb({ rows });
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
    lookupFn: async (host) =>
      host === "internal.example" ? [{ address: "169.254.169.254", family: 4 }] : [{ address: "93.184.216.34", family: 4 }],
  });
  return { service, sent, issued, db };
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
      payload,
    };
    expect(await service.dispatch(args)).toEqual({ deliveredChannels: 1 });
    expect(sent[0]?.user.userId).toBe("team:t1");
    expect(await service.dispatch(args)).toEqual({ deliveredChannels: 0 });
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
      payload: { ...payload, alertType: "healthcheck.status" },
      thread: { key: "healthcheck.status.sys-a", event: "start" },
    });
    expect(sent[0]?.notification.thread?.key).toBe("healthcheck.status.sys-a");
    expect(sent[0]?.notification.alertType).toBe("healthcheck.status");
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
