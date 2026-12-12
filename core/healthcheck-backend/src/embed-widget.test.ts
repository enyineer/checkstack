import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";

import { registerHealthcheckEmbedWidgets } from "./embed-widget";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend";

/**
 * The healthcheck embed widgets render HUMAN labels: no raw health enum, no ISO
 * timestamp rendered as text, no boolean. Each DTO is checked for that, so a
 * raw value can never reach the host.
 */

/** Collect the widgets a registrar contributes. */
function collect(): EmbedWidgetRegistration[] {
  const widgets: EmbedWidgetRegistration[] = [];
  const ext = { register: (widget: EmbedWidgetRegistration) => widgets.push(widget) } as unknown as WidgetExtensionPoint;
  registerHealthcheckEmbedWidgets(ext);
  return widgets;
}

function widget(id: string): EmbedWidgetRegistration {
  const found = collect().find((entry) => entry.id === id);
  if (!found) throw new Error(`widget ${id} not registered`);
  return found;
}

/** A fake RPC client answering the healthcheck + catalog procedures. */
function fakeRpc({
  statuses,
  systems = [],
}: {
  statuses: Record<string, unknown>;
  systems?: Array<{ id: string; name: string }>;
}): RpcClient {
  const clients: Record<string, unknown> = {
    "healthcheck": {
      getBulkSystemHealthStatus: async () => ({ statuses }),
      getHistory: async () => ({ runs: [], total: 0 }),
    },
    "catalog": {
      listSystems: async () => ({ systems }),
    },
  };
  return {
    forPlugin: (def: { id?: string; pluginId?: string }) =>
      clients[(def as { pluginId?: string }).pluginId ?? ""] ?? {},
  } as unknown as RpcClient;
}

const RAW_ENUMS = ["healthy", "unhealthy", "degraded", "unknown"];

describe("healthcheck embed widgets", () => {
  it("registers the card, section, checks and recent-runs widgets", () => {
    const ids = collect().map((entry) => entry.id);
    expect(ids).toContain("healthcheck.health");
    expect(ids).toContain("healthcheck.healthSection");
    expect(ids).toContain("healthcheck.checks");
    expect(ids).toContain("healthcheck.recentRuns");
  });

  it("health (card) shows the linked system's status and checks summary, never a raw enum", async () => {
    const rpc = fakeRpc({
      statuses: {
        sys1: {
          status: "degraded",
          checkStatuses: [
            { configurationName: "HTTP /healthz", status: "healthy", lastRunAt: new Date() },
            { configurationName: "Checkout flow", status: "degraded", lastRunAt: new Date() },
            { configurationName: "TLS certificate", status: "healthy", lastRunAt: new Date() },
          ],
        },
      },
    });
    const dto = (await widget("healthcheck.health").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
    })) as { items: Array<{ badge: string; title: string; tone: string }> };

    expect(dto.items).toHaveLength(1);
    expect(dto.items[0]?.badge).toBe("Degraded");
    expect(dto.items[0]?.title).toBe("2 of 3 checks passing");
    expect(dto.items[0]?.tone).toBe("warning");
    for (const raw of RAW_ENUMS) {
      expect(JSON.stringify(dto)).not.toContain(`"${raw}"`);
    }
  });

  it("renders the status as the toned badge, not a stray 'Health' badge", () => {
    const layout = JSON.stringify(widget("healthcheck.health").layout);
    expect(layout).not.toContain('"Health"');
    expect(widget("healthcheck.health").layout.root).toMatchObject({ type: "list" });
  });

  it("health shows No data when no health source answered", async () => {
    const rpc = fakeRpc({ statuses: {} });
    const dto = (await widget("healthcheck.healthSection").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
    })) as { items: Array<{ badge: string; tone: string }> };
    expect(dto.items[0]?.badge).toBe("No data");
    expect(dto.items[0]?.tone).toBe("neutral");
  });

  it("health shows a clear empty state when nothing is linked", async () => {
    const rpc = fakeRpc({ statuses: {} });
    const dto = (await widget("healthcheck.health").resolve({
      context: { systemIds: [], rpcClient: rpc, environment: "production" },
    })) as { items: Array<{ badge: string }> };
    expect(dto.items[0]?.badge).toBe("No linked system");
  });

  it("checks renders each check with a human result", async () => {
    const rpc = fakeRpc({
      statuses: {
        sys1: {
          status: "degraded",
          checkStatuses: [
            { configurationName: "HTTP /healthz", status: "healthy", lastRunAt: new Date("2026-12-12T05:00:00.000Z") },
            { configurationName: "Checkout flow", status: "unhealthy", lastRunAt: new Date("2026-12-12T05:10:00.000Z") },
          ],
        },
      },
    });
    const dto = (await widget("healthcheck.checks").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
    })) as { checks: Array<{ check: string; result: string; at: string }> };

    expect(dto.checks.map((entry) => entry.check)).toEqual([
      "HTTP /healthz",
      "Checkout flow",
    ]);
    expect(dto.checks.map((entry) => entry.result)).toEqual(["Healthy", "Unhealthy"]);
    // The one time it shows is a machine instant the host formats.
    expect(dto.checks[0]?.at).toBe("2026-12-12T05:00:00.000Z");
    for (const raw of RAW_ENUMS) {
      expect(dto.checks.map((entry) => entry.result)).not.toContain(raw);
    }
  });

  it("recent runs (home) names the system, never its raw id", async () => {
    const rpc = {
      forPlugin: (def: { pluginId?: string }) => {
        if (def.pluginId === "healthcheck") {
          return {
            getHistory: async () => ({
              runs: [
                {
                  id: "run1",
                  configurationId: "cfg1",
                  systemId: "sys1",
                  status: "healthy",
                  timestamp: new Date("2026-12-12T05:00:00.000Z"),
                },
              ],
              total: 1,
            }),
          };
        }
        return { listSystems: async () => ({ systems: [{ id: "sys1", name: "checkout-api" }] }) };
      },
    } as unknown as RpcClient;
    const dto = (await widget("healthcheck.recentRuns").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
    })) as { runs: Array<{ system: string; result: string; at: string }> };

    expect(dto.runs[0]?.system).toBe("checkout-api");
    expect(dto.runs[0]?.result).toBe("Healthy");
    expect(JSON.stringify(dto)).not.toContain("sys1");
  });
});
