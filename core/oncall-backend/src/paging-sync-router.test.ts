import { describe, expect, test } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  createFixtureSyncProvider,
  FIXTURE_PLUGIN_ID,
} from "./fixtures/paging-sync-fixture";
import { createPagingSyncProviderRegistry } from "./paging-sync-providers";
import { createPagingSyncHandlers } from "./paging-sync-router";
import {
  asPagingSyncStore,
  FakePagingSyncStore,
} from "./paging-sync-store-fake";

const PROVIDER = `${FIXTURE_PLUGIN_ID}.pager`;

function setup() {
  const store = new FakePagingSyncStore();
  const connections = {
    get: async ({ connectionId }: { connectionId: string }) =>
      connectionId === "c1"
        ? {
            id: "c1",
            providerId: PROVIDER,
            name: "Prod",
            config: { baseUrl: "https://pager.test" },
          }
        : connectionId === "jira"
          ? {
              id: "jira",
              providerId: "integration-jira.jira",
              name: "Jira",
              config: {},
            }
          : undefined,
    list: async ({
      integrationProviderId,
    }: {
      integrationProviderId: string;
    }) => {
      expect(integrationProviderId).toBe(PROVIDER);
      return [{ id: "c1", name: "Prod" }];
    },
  };
  const providers = createPagingSyncProviderRegistry({
    connections,
    createInbound: () => ({
      acknowledge: async () => ({ status: "applied" }),
      resolve: async () => ({ status: "applied" }),
      openLinks: async () => [],
    }),
  });
  providers.register({
    owner: { pluginId: FIXTURE_PLUGIN_ID },
    provider: createFixtureSyncProvider().provider,
  });
  const handlers = createPagingSyncHandlers({
    store: asPagingSyncStore(store),
    providers,
    connections,
  });
  const run = <T>(procedure: unknown, input: unknown): Promise<T> =>
    call(procedure as never, input as never, {
      context: createMockRpcContext() as never,
    }) as Promise<T>;
  return { handlers, run, store };
}

describe("paging-sync procedures", () => {
  test("lists providers with metadata and declared capabilities", async () => {
    const { handlers, run } = setup();
    expect(await run(handlers.listPagingSyncProviders, undefined)).toEqual([
      {
        id: PROVIDER,
        label: "Fixture pager",
        description: "An in-memory incident system for tests.",
        icon: "Siren",
        capabilities: { inbound: true, services: true },
      },
    ]);
  });

  test("lists connections, services and tests a connection", async () => {
    const { handlers, run } = setup();
    expect(
      await run(handlers.listPagingSyncConnections, { providerId: PROVIDER }),
    ).toEqual([{ id: "c1", name: "Prod" }]);
    expect(
      await run(handlers.listPagingSyncServices, {
        providerId: PROVIDER,
        connectionId: "c1",
      }),
    ).toEqual([
      { id: "svc-1", name: "Checkout API", description: null, url: null },
      { id: "svc-2", name: "Search", description: null, url: null },
    ]);
    expect(
      await run(handlers.testPagingSyncConnection, {
        providerId: PROVIDER,
        connectionId: "c1",
      }),
    ).toMatchObject({ ok: true });
    await expect(
      run(handlers.listPagingSyncConnections, { providerId: "nope.nope" }),
    ).rejects.toThrow(/not installed/);
  });

  test("creates, updates, lists and deletes targets", async () => {
    const { handlers, run, store } = setup();
    const created = await run<{
      id: string;
      connectionId: string;
      enabled: boolean;
    }>(handlers.createPagingSyncTarget, {
      name: "Prod pager",
      providerId: PROVIDER,
      connectionId: "c1",
      externalServiceId: "svc-1",
    });
    expect(created).toMatchObject({
      connectionId: "c1",
      enabled: true,
      externalServiceId: "svc-1",
    });
    expect(await run(handlers.listPagingSyncTargets, undefined)).toHaveLength(
      1,
    );

    const updated = await run<{
      enabled: boolean;
      externalServiceId: string | null;
    }>(handlers.updatePagingSyncTarget, {
      id: created.id,
      enabled: false,
      externalServiceId: null,
    });
    expect(updated).toMatchObject({ enabled: false, externalServiceId: null });

    expect(
      await run(handlers.deletePagingSyncTarget, { id: created.id }),
    ).toEqual({ success: true });
    expect(store.targets.size).toBe(0);
    expect(
      await run(handlers.deletePagingSyncTarget, { id: created.id }),
    ).toEqual({ success: false });
  });

  test("refuses an unknown provider, another provider's connection and a duplicate name", async () => {
    const { handlers, run } = setup();
    await expect(
      run(handlers.createPagingSyncTarget, {
        name: "x",
        providerId: "nope.nope",
        connectionId: "c1",
      }),
    ).rejects.toThrow(/not installed/);
    await expect(
      run(handlers.createPagingSyncTarget, {
        name: "x",
        providerId: PROVIDER,
        connectionId: "jira",
      }),
    ).rejects.toThrow(/Pick a connection of this provider/);
    await run(handlers.createPagingSyncTarget, {
      name: "dup",
      providerId: PROVIDER,
      connectionId: "c1",
    });
    await expect(
      run(handlers.createPagingSyncTarget, {
        name: "dup",
        providerId: PROVIDER,
        connectionId: "c1",
      }),
    ).rejects.toThrow(/already exists/);
    await expect(
      run(handlers.updatePagingSyncTarget, { id: "missing", name: "y" }),
    ).rejects.toThrow(/not found/);
  });
});
