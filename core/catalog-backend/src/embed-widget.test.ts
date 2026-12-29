import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend-api";

import { registerCatalogEmbedWidgets } from "./embed-widget";

/** The "My systems" widget names each system, never its raw id. */

function widget(): EmbedWidgetRegistration {
  const widgets: EmbedWidgetRegistration[] = [];
  const ext = {
    register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
  } as unknown as WidgetExtensionPoint;
  registerCatalogEmbedWidgets(ext);
  const found = widgets.find((entry) => entry.id === "catalog.mySystems");
  if (!found) throw new Error("catalog.mySystems not registered");
  return found;
}

describe("catalog mySystems embed widget", () => {
  it("names the linked systems, never their raw ids", async () => {
    const rpc = {
      forPlugin: () => ({
        listSystems: async () => ({
          systems: [
            { id: "sys1", name: "checkout-api", description: "Public checkout API" },
            { id: "sys2", name: "search", description: "Search service" },
          ],
        }),
      }),
    } as unknown as RpcClient;

    const dto = (await widget().resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { systems: Array<{ title: string; subtitle?: string }> };

    expect(dto.systems).toEqual([
      { title: "checkout-api", subtitle: "Public checkout API" },
    ]);
    expect(JSON.stringify(dto)).not.toContain("sys1");
  });

  it("shows a long description shortened, so the widget still loads", async () => {
    const rpc = {
      forPlugin: () => ({
        listSystems: async () => ({
          systems: [{ id: "sys1", name: "checkout-api", description: "long ".repeat(100) }],
        }),
      }),
    } as unknown as RpcClient;
    const dto = await widget().resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    });
    expect(widget().dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("returns no systems when none is linked", async () => {
    const rpc = {
      forPlugin: () => ({
        listSystems: async () => ({ systems: [{ id: "sys1", name: "checkout-api" }] }),
      }),
    } as unknown as RpcClient;
    const dto = (await widget().resolve({
      context: { systemIds: [], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { systems: unknown[] };
    expect(dto.systems).toEqual([]);
  });
});

describe("catalog mySystems reads as the viewer", () => {
  it("lists only the systems the viewer's catalog read returns, never one only the service client sees", async () => {
    const service = {
      forPlugin: () => {
        throw new Error("the service client must not be used");
      },
    } as unknown as RpcClient;
    const viewer = {
      forPlugin: () => ({ listSystems: async () => ({ systems: [{ id: "sys1", name: "Mine", description: null }] }) }),
    } as unknown as RpcClient;
    const dto = (await widget().resolve({
      context: { systemIds: ["sys1", "sys2"], rpcClient: service, userClient: viewer, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { systems: Array<{ title: string }> };
    expect(dto.systems.map((s) => s.title)).toEqual(["Mine"]);
  });
});
