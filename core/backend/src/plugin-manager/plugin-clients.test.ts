import { describe, expect, it } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { optional } from "@checkstack/backend-api";
import { createClientDefinition, testPluginMetadata } from "@checkstack/common";
import { collectClientEdges, resolveClients } from "./plugin-clients";
import { sortPlugins } from "./dependency-sorter";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const CatalogApi = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "clients-catalog" }), contract: {} });
const NotifyApi = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "clients-notify" }), contract: {} });

const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => logger,
} as unknown as Logger;

describe("collectClientEdges", () => {
  it("orders the provider before the consumer for an installed plugin", () => {
    expect(
      collectClientEdges({
        plugins: [
          { pluginId: "incident", clients: { catalog: CatalogApi } },
          testPluginMetadata({ pluginId: "clients-catalog" }),
        ],
      }),
    ).toEqual([{ consumer: "incident", provider: "clients-catalog" }]);
  });

  it("fails the boot for a required client of a plugin that is not installed", () => {
    expect(() =>
      collectClientEdges({
        plugins: [{ pluginId: "incident", clients: { catalog: CatalogApi } }],
      }),
    ).toThrow(/Plugin 'incident' declares the client 'catalog' of plugin 'clients-catalog'/);
  });

  it("tolerates an optional client of a missing plugin, with no edge", () => {
    expect(
      collectClientEdges({
        plugins: [
          { pluginId: "incident", clients: { notify: optional(NotifyApi) } },
        ],
      }),
    ).toEqual([]);
  });

  it("accepts a required client served by a core router that is not a sorted plugin", () => {
    expect(
      collectClientEdges({
        plugins: [{ pluginId: "incident", clients: { catalog: CatalogApi } }],
        knownPluginIds: ["clients-catalog"],
      }),
    ).toEqual([]);
  });
});

describe("resolveClients", () => {
  const rpcClient = stubRpcClient({
    forPlugin: (definition: { pluginId: string }) => ({
      calledFor: definition.pluginId,
    }),
  });

  it("builds a client per entry and leaves a missing optional one undefined", () => {
    const resolved = resolveClients({
      clients: { catalog: CatalogApi, notify: optional(NotifyApi) },
      installedPluginIds: new Set(["clients-catalog"]),
      rpcClient,
    });
    expect(resolved).toEqual({
      catalog: { calledFor: "clients-catalog" },
      notify: undefined,
    });
  });

  it("builds an optional client when its plugin is installed", () => {
    const resolved = resolveClients({
      clients: { notify: optional(NotifyApi) },
      installedPluginIds: new Set(["clients-notify"]),
      rpcClient,
    });
    expect(resolved).toEqual({ notify: { calledFor: "clients-notify" } });
  });
});

describe("sortPlugins with client edges", () => {
  const plugin = (pluginId: string) => ({
    metadata: testPluginMetadata({ pluginId }),
    deps: {},
  });

  it("initializes the plugin a client targets first", () => {
    const order = sortPlugins({
      pendingInits: [plugin("a"), plugin("b")],
      providedBy: new Map(),
      logger,
      softEdges: [{ consumer: "a", provider: "b" }],
    });
    expect(order).toEqual(["b", "a"]);
  });

  it("drops an edge that would close a cycle (two plugins calling each other)", () => {
    const order = sortPlugins({
      pendingInits: [plugin("a"), plugin("b")],
      providedBy: new Map(),
      logger,
      softEdges: [
        { consumer: "a", provider: "b" },
        { consumer: "b", provider: "a" },
      ],
    });
    expect(order).toEqual(["b", "a"]);
  });

  it("never lets a client edge override a hard service dependency", () => {
    const order = sortPlugins({
      pendingInits: [
        { metadata: testPluginMetadata({ pluginId: "a" }), deps: { svc: { id: "svc-b", T: undefined, toString: () => "svc-b" } } },
        plugin("b"),
      ],
      providedBy: new Map([["svc-b", "b"]]),
      logger,
      softEdges: [{ consumer: "b", provider: "a" }],
    });
    expect(order).toEqual(["b", "a"]);
  });
});
