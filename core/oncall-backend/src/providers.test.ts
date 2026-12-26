import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { Versioned } from "@checkstack/common";
import type { ScheduleProvider } from "@checkstack/oncall-backend-api";
import { NATIVE_SCHEDULE_PROVIDER_ID } from "@checkstack/oncall-common";
import type { ProviderConnections } from "./provider-connections";
import {
  collectPages,
  createNativeScheduleProvider,
  createScheduleProviderRegistry,
  MAX_PROVIDER_PAGES,
} from "./providers";
import type { NativeScheduleData } from "./service";

const configSchema = z.object({
  baseUrl: z.string().max(200).describe("Base URL."),
  apiKey: z.string().max(200).optional().describe("API key."),
});

function provider(
  overrides: Partial<ScheduleProvider<z.infer<typeof configSchema>>> = {},
) {
  return {
    id: "goalert",
    label: "GoAlert",
    capabilities: { shifts: true, alerts: false },
    config: new Versioned({ version: 1, schema: configSchema }),
    testConnection: async () => ({ ok: true, message: "ok" }),
    listSchedules: async () => ({ schedules: [], nextCursor: null }),
    listShifts: async () => ({ shifts: [], nextCursor: null }),
    ...overrides,
  } satisfies ScheduleProvider<z.infer<typeof configSchema>>;
}
const owner = (pluginId: string) => ({ pluginId });
const register = ({
  registry,
  pluginId,
  definition,
}: {
  registry: ReturnType<typeof createScheduleProviderRegistry>;
  pluginId: string;
  definition: ScheduleProvider<never> | ScheduleProvider;
}) =>
  registry.register({
    owner: owner(pluginId),
    provider: definition as ScheduleProvider,
  });

describe("schedule provider registry", () => {
  test("stores providers under <pluginId>.<id> and lists the ids sorted", () => {
    const registry = createScheduleProviderRegistry();
    register({ registry, pluginId: "oncall-goalert", definition: provider() });
    register({
      registry,
      pluginId: "x",
      definition: provider({ id: "a-first" }),
    });
    expect(registry.ids()).toEqual(["oncall-goalert.goalert", "x.a-first"]);
    expect(registry.get("oncall-goalert.goalert")?.id).toBe(
      "oncall-goalert.goalert",
    );
    expect(registry.ownerOf("oncall-goalert.goalert")).toBe("oncall-goalert");
    expect(registry.get("goalert")).toBeUndefined();
  });

  test("two plugins may each ship the same local id", () => {
    const registry = createScheduleProviderRegistry();
    register({ registry, pluginId: "a", definition: provider() });
    register({ registry, pluginId: "b", definition: provider() });
    expect(registry.ids()).toEqual(["a.goalert", "b.goalert"]);
  });

  test("the same plugin registering the same id twice throws and names the plugin", () => {
    const registry = createScheduleProviderRegistry();
    register({ registry, pluginId: "oncall-goalert", definition: provider() });
    expect(() =>
      register({
        registry,
        pluginId: "oncall-goalert",
        definition: provider(),
      }),
    ).toThrow(/'oncall-goalert' registered it twice/);
  });

  test("lists providers ordered by `order`, then label", () => {
    const registry = createScheduleProviderRegistry();
    register({
      registry,
      pluginId: "p",
      definition: provider({ id: "z", label: "Zeta" }),
    });
    register({
      registry,
      pluginId: "p",
      definition: provider({ id: "a", label: "Alpha" }),
    });
    register({
      registry,
      pluginId: "p",
      definition: provider({ id: "m", label: "Mid", order: 1 }),
    });
    expect(registry.list().map((p) => p.id)).toEqual(["p.m", "p.a", "p.z"]);
  });

  test("only the on-call plugin may register a builtin provider", () => {
    const registry = createScheduleProviderRegistry();
    expect(() =>
      register({
        registry,
        pluginId: "imposter",
        definition: provider({ kind: "builtin" }),
      }),
    ).toThrow(/only the oncall plugin may register a builtin provider/);
    register({
      registry,
      pluginId: "oncall",
      definition: provider({ id: "native", kind: "builtin" }),
    });
    expect(registry.isBuiltin("oncall.native")).toBe(true);
    expect(registry.isBuiltin("oncall.missing")).toBe(false);
  });

  test("a provider whose capabilities and methods disagree is refused at registration", () => {
    const registry = createScheduleProviderRegistry();
    expect(() =>
      register({
        registry,
        pluginId: "p",
        definition: provider({ capabilities: { shifts: true, alerts: true } }),
      }),
    ).toThrow(
      /declares capabilities.alerts but does not implement createAlert and resolveAlert/,
    );
    expect(() =>
      register({
        registry,
        pluginId: "p",
        definition: provider({
          id: "sneaky",
          createAlert: async () => ({ externalAlertId: "x" }),
          resolveAlert: async () => {},
        }),
      }),
    ).toThrow(
      /implements createAlert and resolveAlert but does not declare capabilities.alerts/,
    );
    expect(registry.ids()).toEqual([]);
  });
});

describe("schedule provider uninstall", () => {
  test("a plugin's providers leave with it and the others stay", () => {
    const registry = createScheduleProviderRegistry();
    register({ registry, pluginId: "oncall-gone", definition: provider() });
    register({
      registry,
      pluginId: "oncall-keep",
      definition: provider({ id: "pagerduty" }),
    });
    unregisterAllRegistriesByOwner({ pluginId: "oncall-gone" });
    expect(registry.ids()).toEqual(["oncall-keep.pagerduty"]);
    expect(registry.ownerOf("oncall-gone.goalert")).toBeUndefined();
    expect(registry.get("oncall-gone.goalert")).toBeUndefined();
  });
});

describe("collectPages", () => {
  test("walks cursors to the end, in order", async () => {
    const pages: Record<
      string,
      { items: number[]; nextCursor: string | null }
    > = {
      start: { items: [1, 2], nextCursor: "b" },
      b: { items: [3], nextCursor: null },
    };
    const seen: Array<string | null> = [];
    const items = await collectPages({
      what: "numbers",
      fetchPage: async ({ cursor }) => {
        seen.push(cursor);
        return pages[cursor ?? "start"]!;
      },
    });
    expect(items).toEqual([1, 2, 3]);
    expect(seen).toEqual([null, "b"]);
  });

  test("a repeated cursor and an endless list fail loudly instead of looping", async () => {
    await expect(
      collectPages({
        what: "numbers",
        fetchPage: async () => ({ items: [1], nextCursor: "same" }),
      }),
    ).rejects.toThrow(/same cursor twice while listing numbers/);
    let n = 0;
    await expect(
      collectPages({
        what: "numbers",
        fetchPage: async () => ({ items: [1], nextCursor: `c${(n += 1)}` }),
      }),
    ).rejects.toThrow(new RegExp(`more than ${MAX_PROVIDER_PAGES} pages`));
  });
});

describe("native schedule provider", () => {
  const data: NativeScheduleData = {
    scheduleId: "s1",
    timeZone: "UTC",
    layers: [
      {
        id: "l1",
        name: "Primary",
        position: 0,
        startDate: "2026-01-05",
        handoffTime: "09:00",
        rotationLength: 1,
        rotationUnit: "weeks",
        simultaneous: false,
        participants: ["alice", "bob"],
        restrictions: [],
      },
    ],
    overrides: [],
  };
  const native = createNativeScheduleProvider({
    service: {
      getScheduleRow: async ({ id }) =>
        id === "s1"
          ? ({ id: "s1", timeZone: "UTC", name: "Platform" } as never)
          : undefined,
      loadNativeData: async () => new Map([["s1", data]]),
      listAllSchedules: async () => [{ id: "s1", name: "Platform" }],
    },
  });
  const registry = createScheduleProviderRegistry();
  registry.register({ owner: owner("oncall"), provider: native });
  const handle = registry.get(NATIVE_SCHEDULE_PROVIDER_ID)!;

  test("is the builtin provider and its stored id is the qualified one", () => {
    expect(NATIVE_SCHEDULE_PROVIDER_ID).toBe("oncall.native");
    expect(handle.kind).toBe("builtin");
    expect(handle.capabilities).toEqual({ shifts: true, alerts: false });
  });

  test("serves a native schedule's shifts through the provider interface", async () => {
    const shifts = await handle.listShifts({
      connectionId: null,
      externalScheduleId: "s1",
      from: new Date("2026-01-05T00:00:00Z"),
      to: new Date("2026-01-20T00:00:00Z"),
    });
    expect(
      shifts.map((s) => [s.userRef.checkstackUserId, s.start.toISOString()]),
    ).toEqual([
      ["alice", "2026-01-05T09:00:00.000Z"],
      ["bob", "2026-01-12T09:00:00.000Z"],
      ["alice", "2026-01-19T09:00:00.000Z"],
    ]);
  });

  test("an unknown schedule has no shifts", async () => {
    expect(
      await handle.listShifts({
        connectionId: null,
        externalScheduleId: "missing",
        from: new Date("2026-01-05T00:00:00Z"),
        to: new Date("2026-01-20T00:00:00Z"),
      }),
    ).toEqual([]);
  });

  test("lists its schedules and passes its own connection test", async () => {
    expect(await handle.listSchedules({ connectionId: null })).toEqual([
      { id: "s1", name: "Platform" },
    ]);
    expect((await handle.test({ connectionId: null })).ok).toBe(true);
  });
});

describe("connection-resolving external providers", () => {
  const calls: unknown[] = [];
  const spy = provider({
    capabilities: { shifts: true, alerts: true },
    testConnection: async ({ config }) => {
      calls.push(config);
      return { ok: true, message: "reachable" };
    },
    listShifts: async ({ config }) => {
      calls.push(config);
      return { shifts: [], nextCursor: null };
    },
    listSchedules: async ({ config, cursor }) => {
      calls.push(config);
      return cursor === null
        ? { schedules: [{ id: "s1", name: "One" }], nextCursor: "more" }
        : {
            schedules: [{ id: "s2", name: "Two", timeZone: "UTC" }],
            nextCursor: null,
          };
    },
    createAlert: async ({ config }) => {
      calls.push(config);
      return { externalAlertId: "d1" };
    },
    resolveAlert: async ({ config }) => {
      calls.push(config);
    },
  });
  const connections: ProviderConnections = {
    get: async ({ connectionId }) =>
      connectionId === "c1"
        ? {
            id: "c1",
            providerId: "oncall-goalert.goalert",
            name: "Prod",
            config: { baseUrl: "https://g.test", apiKey: "k" },
          }
        : connectionId === "other"
          ? {
              id: "other",
              providerId: "integration-jira.jira",
              name: "Jira",
              config: {},
            }
          : connectionId === "stale"
            ? {
                id: "stale",
                providerId: "oncall-goalert.goalert",
                name: "Old",
                config: { baseUrl: 7 },
              }
            : undefined,
    list: async () => [],
  };
  const registry = createScheduleProviderRegistry({ connections });
  register({ registry, pluginId: "oncall-goalert", definition: spy });
  const wrapped = registry.get("oncall-goalert.goalert")!;
  const window = {
    externalScheduleId: "s1",
    from: new Date(0),
    to: new Date(1),
  };

  test("the provider receives the connection's resolved, parsed config, not the id", async () => {
    calls.length = 0;
    await wrapped.listSchedules({ connectionId: "c1" });
    await wrapped.listShifts({ ...window, connectionId: "c1" });
    await wrapped.createAlert({
      connectionId: "c1",
      externalServiceId: "svc",
      summary: "s",
      dedupKey: "d",
      details: {},
      severity: null,
      priority: null,
      escalationTarget: null,
      links: [],
    });
    await wrapped.resolveAlert({
      connectionId: "c1",
      externalServiceId: "svc",
      externalAlertId: "d",
    });
    await wrapped.test({ connectionId: "c1" });
    // listSchedules reads two pages: 2 + shifts + create + resolve + test.
    expect(calls).toHaveLength(6);
    for (const call of calls) {
      expect(call).toEqual({ baseUrl: "https://g.test", apiKey: "k" });
    }
  });

  test("listSchedules walks every page", async () => {
    expect(await wrapped.listSchedules({ connectionId: "c1" })).toEqual([
      { id: "s1", name: "One" },
      { id: "s2", name: "Two", timeZone: "UTC" },
    ]);
  });

  test("no connection, a vanished connection and another provider's connection are clear errors", async () => {
    await expect(wrapped.listSchedules({ connectionId: null })).rejects.toThrow(
      /No GoAlert connection is set/,
    );
    await expect(
      wrapped.listShifts({ ...window, connectionId: "gone" }),
    ).rejects.toThrow(/no longer exists/);
    await expect(
      wrapped.listShifts({ ...window, connectionId: "other" }),
    ).rejects.toThrow(/is not a GoAlert connection/);
  });

  test("a stored connection that no longer fits the provider's schema names the fields, not the values", async () => {
    await expect(
      wrapped.listSchedules({ connectionId: "stale" }),
    ).rejects.toThrow(/baseUrl: .*Open it under Integrations/);
  });

  test("test() turns a provider failure into a failed result, never a throw", async () => {
    const failing = createScheduleProviderRegistry({ connections });
    register({
      registry: failing,
      pluginId: "oncall-goalert",
      definition: provider({
        testConnection: async () => {
          throw new Error("401 from the provider");
        },
      }),
    });
    const result = await failing
      .get("oncall-goalert.goalert")!
      .test({ connectionId: "c1" });
    expect(result).toMatchObject({
      ok: false,
      message: "401 from the provider",
    });
    // A connection of another provider is also a failed result, with the reason.
    const wrong = await failing
      .get("oncall-goalert.goalert")!
      .test({ connectionId: "other" });
    expect(wrong.ok).toBe(false);
    expect(wrong.message).toMatch(/is not a GoAlert connection/);
  });

  test("capabilities the provider did not declare are refused when called", async () => {
    const plain = createScheduleProviderRegistry({ connections });
    register({
      registry: plain,
      pluginId: "oncall-goalert",
      definition: provider({ id: "plain" }),
    });
    await expect(
      plain.get("oncall-goalert.plain")!.createAlert({
        connectionId: "c1",
        externalServiceId: "svc",
        summary: "s",
        dedupKey: "d",
        details: {},
        severity: null,
        priority: null,
        escalationTarget: null,
        links: [],
      }),
    ).rejects.toThrow(/does not support alert hand-off/);
  });
});
