import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend";

import { registerMaintenanceEmbedWidgets } from "./embed-widget";

/** The maintenance embed widgets render human status words and system names. */

function widget(id: string): EmbedWidgetRegistration {
  const widgets: EmbedWidgetRegistration[] = [];
  const ext = {
    register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
  } as unknown as WidgetExtensionPoint;
  registerMaintenanceEmbedWidgets(ext);
  const found = widgets.find((entry) => entry.id === id);
  if (!found) throw new Error(`${id} not registered`);
  return found;
}

const rpc = {
  forPlugin: (def: { pluginId?: string }) => {
    if (def.pluginId === "catalog") {
      return { listSystems: async () => ({ systems: [{ id: "sys1", name: "checkout-api" }] }) };
    }
    return {
      getBulkMaintenancesForSystems: async () => ({
        maintenances: {
          sys1: [
            {
              id: "m1",
              title: "Checkout TLS certificate rotation",
              status: "in_progress",
              startAt: new Date("2026-12-12T05:50:00.000Z"),
            },
            {
              id: "m2",
              title: "Postgres upgrade",
              status: "completed",
              startAt: new Date("2026-12-02T03:50:00.000Z"),
            },
          ],
        },
      }),
    };
  },
} as unknown as RpcClient;

describe("maintenance embed widgets", () => {
  it("entity section names the window status, never the raw enum", async () => {
    const dto = (await widget("maintenance.forEntity").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
    })) as { windows: Array<{ title: string; system: string; status: string; at: string }> };

    // Completed windows are dropped.
    expect(dto.windows).toHaveLength(1);
    expect(dto.windows[0]?.status).toBe("In progress");
    expect(dto.windows[0]?.system).toBe("checkout-api");
    expect(dto.windows[0]?.at).toBe("2026-12-12T05:50:00.000Z");
    expect(JSON.stringify(dto)).not.toContain("in_progress");
    expect(JSON.stringify(dto)).not.toContain("sys1");
  });

  it("home lists the same windows with the system name", async () => {
    const dto = (await widget("maintenance.upcomingHome").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
    })) as { windows: Array<{ system: string }> };
    expect(dto.windows[0]?.system).toBe("checkout-api");
  });

  it("returns no windows when no system is linked", async () => {
    for (const id of ["maintenance.forEntity", "maintenance.upcomingHome"]) {
      const dto = (await widget(id).resolve({
        context: { systemIds: [], rpcClient: rpc, environment: "production" },
      })) as { windows: unknown[] };
      expect(dto.windows).toEqual([]);
    }
  });
});
