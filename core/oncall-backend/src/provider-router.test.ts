import { describe, expect, test } from "bun:test";
import { call } from "@orpc/server";
import { z } from "zod";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { CachedScope } from "@checkstack/cache-utils";
import { Versioned } from "@checkstack/common";
import type { ScheduleProvider } from "@checkstack/oncall-backend-api";
import type { Schedule } from "@checkstack/oncall-common";
import { createProviderHandlers, mappingScopeOf } from "./provider-router";
import type { ProviderConnections } from "./provider-connections";
import { createScheduleProviderRegistry } from "./providers";
import type { OncallService } from "./service";
import type { ExternalUserMappings } from "./user-mapping";
import type { OnCallDirectory } from "./on-call";

const plugin = { pluginId: "oncall-goalert" };
const schedule: Schedule = {
  id: "sch1",
  name: "Prod",
  description: null,
  timeZone: "UTC",
  providerId: "oncall-goalert.goalert",
  providerConfigRef: "conn1",
  externalScheduleId: "g-sched",
  createdAt: new Date(0),
  updatedAt: new Date(0),
};
const native: Schedule = {
  ...schedule,
  id: "nat",
  providerId: "oncall.native",
  providerConfigRef: null,
  externalScheduleId: null,
};

function setup({ failing = false }: { failing?: boolean } = {}) {
  const provider: ScheduleProvider<Record<string, never>> = {
    id: "goalert",
    label: "GoAlert",
    description: "Schedules from GoAlert.",
    icon: "PhoneCall",
    docsUrl: "https://docs.test/goalert",
    capabilities: { shifts: true, alerts: true },
    config: new Versioned({ version: 1, schema: z.object({}) }),
    testConnection: async () => {
      if (failing) throw new Error("GoAlert rejected the API key (HTTP 401).");
      return { ok: true, message: "Connected." };
    },
    listSchedules: async () => {
      if (failing) throw new Error("GoAlert rejected the API key (HTTP 401).");
      return {
        schedules: [
          {
            id: "g-sched",
            name: "Prod rota",
            timeZone: "Europe/Berlin",
            url: "https://g.test/s/1",
          },
        ],
        nextCursor: null,
      };
    },
    listShifts: async ({ from, to }) => {
      if (failing) throw new Error("GoAlert is down");
      return {
        shifts: [
          {
            userRef: {
              externalId: "g1",
              name: "Alice",
              email: "a@x.test",
              checkstackUserId: null,
            },
            start: from,
            end: to,
          },
          {
            userRef: {
              externalId: "g2",
              name: "Bob",
              email: null,
              checkstackUserId: null,
            },
            start: from,
            end: to,
          },
        ],
        nextCursor: null,
      };
    },
    createAlert: async () => ({ externalAlertId: "x" }),
    resolveAlert: async () => {},
  };
  const connections: ProviderConnections = {
    get: async ({ connectionId }) =>
      connectionId === "conn1"
        ? {
            id: "conn1",
            providerId: "oncall-goalert.goalert",
            name: "Prod GoAlert",
            config: {},
          }
        : undefined,
    list: async ({ integrationProviderId }) => {
      expect(integrationProviderId).toBe("oncall-goalert.goalert");
      return [{ id: "conn1", name: "Prod GoAlert" }];
    },
  };
  const providers = createScheduleProviderRegistry({ connections });
  providers.register({
    owner: { pluginId: "oncall" },
    provider: {
      ...provider,
      id: "native",
      label: "Checkstack",
      kind: "builtin",
      capabilities: { shifts: true, alerts: false },
      createAlert: undefined,
      resolveAlert: undefined,
    } as ScheduleProvider,
  });
  providers.register({ owner: plugin, provider: provider as ScheduleProvider });
  const written: unknown[] = [];
  const mappings = {
    describePeople: async ({
      refs,
    }: {
      refs: Array<{
        externalId: string;
        name: string | null;
        email: string | null;
      }>;
    }) =>
      refs.map((r) => ({
        externalId: r.externalId,
        name: r.name,
        email: r.email,
        userId: r.externalId === "g1" ? "u1" : null,
        source: r.externalId === "g1" ? ("email" as const) : null,
      })),
    setMapping: async (args: unknown) => {
      written.push(args);
    },
  } as unknown as ExternalUserMappings;
  const service = {
    getScheduleRow: async ({ id }: { id: string }) =>
      id === "sch1" ? schedule : id === "nat" ? native : undefined,
  } as unknown as OncallService;
  const directory = {
    userNames: async ({ ids }: { ids: string[] }) =>
      new Map(ids.map((id) => [id, id === "ghost" ? null : `Name of ${id}`])),
  } as unknown as OnCallDirectory;
  const cache = {
    wrap: async <T>({ loader }: { loader: () => Promise<T> }) => loader(),
  } as unknown as CachedScope;
  const handlers = createProviderHandlers({
    service,
    providers,
    connections,
    mappings,
    directory,
    cache,
  });
  const run = <T>(procedure: unknown, input: unknown): Promise<T> =>
    call(procedure as never, input as never, {
      context: createMockRpcContext() as never,
    }) as Promise<T>;
  return { handlers, run, written };
}

describe("provider procedures", () => {
  test("lists installed providers with their metadata, kind and declared capabilities", async () => {
    const { handlers, run } = setup();
    expect(await run(handlers.listScheduleProviders, undefined)).toEqual([
      {
        id: "oncall.native",
        kind: "builtin",
        label: "Checkstack",
        description: "Schedules from GoAlert.",
        icon: "PhoneCall",
        docsUrl: "https://docs.test/goalert",
        capabilities: { shifts: true, alerts: false },
      },
      {
        id: "oncall-goalert.goalert",
        kind: "external",
        label: "GoAlert",
        description: "Schedules from GoAlert.",
        icon: "PhoneCall",
        docsUrl: "https://docs.test/goalert",
        capabilities: { shifts: true, alerts: true },
      },
    ]);
  });

  test("tests a provider connection; a failing check is a result, not an error", async () => {
    const ok = setup();
    expect(
      await ok.run(ok.handlers.testScheduleProvider, {
        providerId: "oncall-goalert.goalert",
        connectionId: "conn1",
      }),
    ).toMatchObject({ ok: true, message: "Connected." });
    const bad = setup({ failing: true });
    expect(
      await bad.run(bad.handlers.testScheduleProvider, {
        providerId: "oncall-goalert.goalert",
        connectionId: "conn1",
      }),
    ).toMatchObject({
      ok: false,
      message: expect.stringContaining("rejected the API key"),
    });
  });

  test("lists a provider's connections under its integration provider id", async () => {
    const { handlers, run } = setup();
    expect(
      await run(handlers.listProviderConnections, {
        providerId: "oncall-goalert.goalert",
      }),
    ).toEqual([{ id: "conn1", name: "Prod GoAlert" }]);
    await expect(
      run(handlers.listProviderConnections, { providerId: "oncall.native" }),
    ).rejects.toThrow(/not installed/);
  });

  test("lists the provider's schedules for a connection; a provider failure is shown, not hidden", async () => {
    const ok = setup();
    expect(
      await ok.run(ok.handlers.listProviderSchedules, {
        providerId: "oncall-goalert.goalert",
        connectionId: "conn1",
      }),
    ).toEqual([
      {
        id: "g-sched",
        name: "Prod rota",
        description: null,
        timeZone: "Europe/Berlin",
        url: "https://g.test/s/1",
      },
    ]);
    const bad = setup({ failing: true });
    await expect(
      bad.run(bad.handlers.listProviderSchedules, {
        providerId: "oncall-goalert.goalert",
        connectionId: "conn1",
      }),
    ).rejects.toThrow(/rejected the API key/);
  });

  test("lists the external people with their mapped user's name", async () => {
    const { handlers, run } = setup();
    const people = await run<
      Array<{
        externalId: string;
        userId: string | null;
        userName: string | null;
        source: string | null;
      }>
    >(handlers.listExternalPeople, { scheduleId: "sch1" });
    expect(people).toEqual([
      expect.objectContaining({
        externalId: "g1",
        userId: "u1",
        userName: "Name of u1",
        source: "email",
      }),
      expect.objectContaining({
        externalId: "g2",
        userId: null,
        userName: null,
        source: null,
      }),
    ]);
    await expect(
      run(handlers.listExternalPeople, { scheduleId: "nat" }),
    ).rejects.toThrow(/no external people/);
    await expect(
      run(handlers.listExternalPeople, { scheduleId: "nope" }),
    ).rejects.toThrow(/not found/);
  });

  test("sets a mapping in the schedule's provider and connection scope; refuses an unknown user", async () => {
    const { handlers, run, written } = setup();
    await run(handlers.setExternalUserMapping, {
      scheduleId: "sch1",
      externalId: "g2",
      userId: "u9",
      externalName: "Bob",
    });
    expect(written).toEqual([
      {
        scope: { providerId: "oncall-goalert.goalert", connectionRef: "conn1" },
        externalId: "g2",
        externalName: "Bob",
        userId: "u9",
      },
    ]);
    await expect(
      run(handlers.setExternalUserMapping, {
        scheduleId: "sch1",
        externalId: "g2",
        userId: "ghost",
      }),
    ).rejects.toThrow(/does not exist/);
    await run(handlers.setExternalUserMapping, {
      scheduleId: "sch1",
      externalId: "g2",
      userId: null,
    });
    expect(written).toHaveLength(2);
  });

  test("the mapping scope is the provider and its connection", () => {
    expect(mappingScopeOf({ schedule })).toEqual({
      providerId: "oncall-goalert.goalert",
      connectionRef: "conn1",
    });
  });
});
