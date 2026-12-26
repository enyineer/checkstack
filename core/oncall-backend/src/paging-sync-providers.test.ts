import { describe, expect, test } from "bun:test";
import {
  createFixtureSyncProvider,
  FIXTURE_PLUGIN_ID,
} from "./fixtures/paging-sync-fixture";
import type { ProviderConnections } from "./provider-connections";
import { createPagingSyncProviderRegistry } from "./paging-sync-providers";
import type { PagingSyncInbound } from "@checkstack/oncall-backend-api";

const connections: ProviderConnections = {
  get: async ({ connectionId }) =>
    connectionId === "c1"
      ? {
          id: "c1",
          providerId: `${FIXTURE_PLUGIN_ID}.pager`,
          name: "Prod",
          config: { baseUrl: "https://pager.test" },
        }
      : connectionId === "plain"
        ? {
            id: "plain",
            providerId: `${FIXTURE_PLUGIN_ID}.pager`,
            name: "Plain",
            config: { baseUrl: "http://pager.test" },
          }
        : connectionId === "other"
          ? {
              id: "other",
              providerId: "integration-jira.jira",
              name: "Jira",
              config: {},
            }
          : undefined,
  list: async () => [],
};
const inbound = (providerId: string): PagingSyncInbound => ({
  acknowledge: async () => ({ status: "applied" }),
  resolve: async () => ({ status: "applied" }),
  openLinks: async () => [{ externalId: providerId, connectionId: null }],
});
const build = () =>
  createPagingSyncProviderRegistry({
    connections,
    createInbound: ({ providerId }) => inbound(providerId),
  });

describe("paging-sync provider registry", () => {
  test("stores a provider under <pluginId>.<id> and serves it ordered by label", () => {
    const registry = build();
    registry.register({
      owner: { pluginId: FIXTURE_PLUGIN_ID },
      provider: createFixtureSyncProvider().provider,
    });
    registry.register({
      owner: { pluginId: "oncall-aaa" },
      provider: {
        ...createFixtureSyncProvider({ id: "z" }).provider,
        label: "Aardvark",
      },
    });
    expect(registry.ids()).toEqual([
      "oncall-aaa.z",
      `${FIXTURE_PLUGIN_ID}.pager`,
    ]);
    expect(registry.list().map((p) => p.id)).toEqual([
      "oncall-aaa.z",
      `${FIXTURE_PLUGIN_ID}.pager`,
    ]);
    expect(registry.get(`${FIXTURE_PLUGIN_ID}.pager`)?.ownerPluginId).toBe(
      FIXTURE_PLUGIN_ID,
    );
    expect(registry.get("pager")).toBeUndefined();
  });

  test("a duplicate id throws and names both plugins; two plugins may share a local id", () => {
    const registry = build();
    registry.register({
      owner: { pluginId: "plugin-a" },
      provider: createFixtureSyncProvider().provider,
    });
    registry.register({
      owner: { pluginId: "plugin-b" },
      provider: createFixtureSyncProvider().provider,
    });
    expect(registry.ids()).toEqual(["plugin-a.pager", "plugin-b.pager"]);
    expect(() =>
      registry.register({
        owner: { pluginId: "plugin-a" },
        provider: createFixtureSyncProvider().provider,
      }),
    ).toThrow(
      /Duplicate oncall.pagingSyncProvider "plugin-a.pager": plugin 'plugin-a' registered it twice/,
    );
  });

  test("capabilities that disagree with the methods are refused at registration", () => {
    const registry = build();
    const fixture = createFixtureSyncProvider({ inbound: false }).provider;
    expect(() =>
      registry.register({
        owner: { pluginId: "p" },
        provider: {
          ...fixture,
          capabilities: { inbound: true, services: true },
        },
      }),
    ).toThrow(
      /declares capabilities.inbound but does not implement bindInbound/,
    );
    expect(() =>
      registry.register({
        owner: { pluginId: "p" },
        provider: {
          ...fixture,
          capabilities: { inbound: false, services: false },
        },
      }),
    ).toThrow(
      /implements listServices but does not declare capabilities.services/,
    );
    expect(registry.ids()).toEqual([]);
  });

  test("the provider is handed callbacks bound to ITS qualified id, once", () => {
    const registry = build();
    const fixture = createFixtureSyncProvider();
    registry.register({
      owner: { pluginId: FIXTURE_PLUGIN_ID },
      provider: fixture.provider,
    });
    return expect(fixture.inbound.openLinks({ limit: 1 })).resolves.toEqual([
      { externalId: `${FIXTURE_PLUGIN_ID}.pager`, connectionId: null },
    ]);
  });

  test("a provider whose bindInbound throws is not left registered", () => {
    const registry = build();
    const fixture = createFixtureSyncProvider().provider;
    expect(() =>
      registry.register({
        owner: { pluginId: "p" },
        provider: {
          ...fixture,
          bindInbound: () => {
            throw new Error("cannot start the webhook route");
          },
        },
      }),
    ).toThrow(/cannot start the webhook route/);
    expect(registry.ids()).toEqual([]);
  });

  test("test() resolves the connection and reports a failed check as a result", async () => {
    const registry = build();
    registry.register({
      owner: { pluginId: FIXTURE_PLUGIN_ID },
      provider: createFixtureSyncProvider().provider,
    });
    const handle = registry.get(`${FIXTURE_PLUGIN_ID}.pager`)!;
    expect(await handle.test({ connectionId: "c1" })).toMatchObject({
      ok: true,
      message: "Reachable",
    });
    expect(await handle.test({ connectionId: "plain" })).toMatchObject({
      ok: false,
      message: "Use https",
    });
    expect(await handle.test({ connectionId: "other" })).toMatchObject({
      ok: false,
      message: expect.stringContaining("is not a Fixture pager connection"),
    });
    expect(await handle.test({ connectionId: "gone" })).toMatchObject({
      ok: false,
      message: expect.stringContaining("no longer exists"),
    });
  });

  test("listServices walks every page", async () => {
    const registry = build();
    registry.register({
      owner: { pluginId: FIXTURE_PLUGIN_ID },
      provider: createFixtureSyncProvider().provider,
    });
    expect(
      await registry
        .get(`${FIXTURE_PLUGIN_ID}.pager`)!
        .listServices({ connectionId: "c1" }),
    ).toEqual([
      { id: "svc-1", name: "Checkout API" },
      { id: "svc-2", name: "Search" },
    ]);
  });
});
