import { describe, expect, it } from "bun:test";
import type {
  StatusWidgetTypeExtensionPoint,
  WidgetTypeDefinition,
} from "@checkstack/status-page-backend-api";
import type { WidgetResolveContext } from "@checkstack/status-page-backend-api";
import { stubRpcClient } from "@checkstack/test-utils-backend";
import {
  HEALTH_SUBSCRIPTION,
  registerHealthcheckStatusWidgets,
  systemHealthPublicLabels,
} from "./widgets";

function systemHealthWidget(): WidgetTypeDefinition | undefined {
  const byId = new Map<string, WidgetTypeDefinition>();
  const ext: StatusWidgetTypeExtensionPoint = {
    register: (def) => {
      byId.set(def.id, def);
    },
  };
  registerHealthcheckStatusWidgets(ext);
  return [...byId.values()].find((w) => w.id.endsWith("systemHealth"));
}

describe("systemHealthPublicLabels", () => {
  it("returns only the labels the page author set, keyed by system id", () => {
    expect(
      systemHealthPublicLabels({
        config: { items: [{ systemId: "a", label: "Storefront" }, { systemId: "b" }] },
      } as never),
    ).toEqual({ a: "Storefront" });
  });

  it("is registered on the systemHealth widget so a public page names the system by its label, not its id", () => {
    const widget = systemHealthWidget();
    expect(widget?.publicSystemLabels).toBeDefined();
    const labels = widget?.publicSystemLabels?.({
      config: {
        items: [{ systemId: "8f2c-uuid", label: "Storefront" }],
      },
    });
    expect(labels).toEqual({ "8f2c-uuid": "Storefront" });
    expect(Object.values(labels ?? {})).not.toContain("8f2c-uuid");
  });

  it("omits items whose label is empty so the page falls back to the catalog name", () => {
    expect(
      systemHealthPublicLabels({
        config: { items: [{ systemId: "a", label: "" }, { systemId: "b" }] },
      } as never),
    ).toEqual({});
  });

  it("names no systems for an empty widget", () => {
    expect(systemHealthPublicLabels({ config: { items: [] } } as never)).toEqual({});
  });
});

describe("one public name per system on the whole page", () => {
  const systems = [
    { id: "s1", name: "pay-svc-prod-3.internal" },
    { id: "s2", name: "Search" },
  ];
  const ctx: WidgetResolveContext = {
    rpcClient: stubRpcClient({
      forPlugin: () => ({
        listSystems: async () => ({ systems }),
        listGroups: async () => [{ id: "g", name: "All", systemIds: ["s1", "s2"] }],
        getBulkSystemHealthStatus: async () => ({ statuses: {} }),
        getIssues: async () => ({ groups: [] }),
        getRunStats: async () => ({ total: { uptimePct: 100 }, buckets: [] }),
      }),
    }),
    cache: ({ loader }) => loader(),
    locale: "en",
    now: new Date(0),
    publicSystemLabels: { s1: "Payments" },
  };
  const widgets = new Map<string, WidgetTypeDefinition>();
  registerHealthcheckStatusWidgets({ register: (def) => widgets.set(def.id, def) });
  const configs: Record<string, unknown> = {
    banner: { systemIds: ["s1"] },
    systemHealth: { items: [{ systemId: "s1" }] },
    groupStatus: { groupId: "g" },
    uptime: { systemId: "s1", days: 30 },
  };

  it("every block uses the page's label, in the block and in the subscribe list", async () => {
    expect([...widgets.keys()].toSorted()).toEqual(Object.keys(configs).toSorted());
    for (const [id, config] of Object.entries(configs)) {
      const named = await widgets
        .get(id)
        ?.resolveScopedSystemsDetailed?.({ config, ctx });
      expect(named?.[0]).toEqual({ id: "s1", name: "Payments" });
      const block = await widgets.get(id)?.resolvePublic({ config, ctx });
      expect(JSON.stringify(block)).not.toContain("internal");
    }
  });
});

describe("a label typed in the uptime block names the system on the whole page", () => {
  it("a banner before it offers the label, never the catalog name", async () => {
    const widgets = new Map<string, WidgetTypeDefinition>();
    registerHealthcheckStatusWidgets({ register: (def) => widgets.set(def.id, def) });
    const banner = { systemIds: ["s1"] };
    const uptime = { systemId: "s1", days: 30, label: "Payments" };
    const layout: Array<[string, unknown]> = [["banner", banner], ["uptime", uptime]];
    const publicSystemLabels = Object.assign(
      {},
      ...layout.map(([id, config]) => widgets.get(id)?.publicSystemLabels?.({ config })),
    );
    const named = await widgets.get("banner")?.resolveScopedSystemsDetailed?.({
      config: banner,
      ctx: {
        rpcClient: stubRpcClient({
          forPlugin: () => ({
            listSystems: async () => ({
              systems: [{ id: "s1", name: "pay-svc-prod-3.internal" }],
            }),
          }),
        }),
        cache: ({ loader }) => loader(),
        locale: "en",
        now: new Date(0),
        publicSystemLabels,
      },
    });
    expect(named).toEqual([{ id: "s1", name: "Payments" }]);
    expect(
      widgets.get("uptime")?.publicSystemLabels?.({ config: { systemId: "s1", days: 30 } }),
    ).toEqual({});
  });
});

describe("what subscribers are told about a status change", () => {
  it("names the system and its state in the page's words, nothing else", () => {
    const messages = (["unhealthy", "degraded", "healthy"] as const).map(
      (status) => HEALTH_SUBSCRIPTION.publicMessage?.({ systemName: "Payments", status }).title,
    );
    expect(messages).toEqual([
      "Payments is down",
      "Payments is degraded",
      "A problem with Payments is resolved",
    ]);
  });
});
