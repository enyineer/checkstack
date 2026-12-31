import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend-api";

import { registerDashboardsEmbedWidgets } from "./embed-widget";

/**
 * Pre-existing leak, found by the widget access audit: the saved-dashboards
 * widget listed dashboards with the SERVICE client, so any viewer saw every
 * dashboard. It reads as the viewer now.
 */
describe("dashboards.saved reads as the viewer", () => {
  it("shows many tags shortened, so the widget still loads", async () => {
    const widgets: EmbedWidgetRegistration[] = [];
    registerDashboardsEmbedWidgets({
      register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
    } as unknown as WidgetExtensionPoint);
    const saved = widgets.find((entry) => entry.id === "dashboards.saved")!;
    const viewer = {
      forPlugin: () => ({
        listDashboards: async () => ({
          dashboards: [{ title: "Mine", tags: Array.from({ length: 20 }, () => "t".repeat(40)) }],
        }),
      }),
    } as unknown as RpcClient;
    const dto = await saved.resolve({
      context: { systemIds: [], rpcClient: viewer, userClient: viewer, systemNames: new Map(), locale: "en", environment: "production" },
    });
    expect(saved.dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("needs no linked system", () => {
    const widgets: EmbedWidgetRegistration[] = [];
    registerDashboardsEmbedWidgets({
      register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
    } as unknown as WidgetExtensionPoint);
    expect(widgets[0]?.viewerScoped).toBe(true);
  });

  it("lists the dashboards the viewer's own read returns, never one only the service client sees", async () => {
    const widgets: EmbedWidgetRegistration[] = [];
    registerDashboardsEmbedWidgets({
      register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
    } as unknown as WidgetExtensionPoint);
    const saved = widgets.find((entry) => entry.id === "dashboards.saved");
    if (!saved) throw new Error("not registered");
    const service = {
      forPlugin: () => ({
        listDashboards: async () => ({ dashboards: [{ title: "Mine", tags: [] }, { title: "PRIVATE", tags: [] }] }),
      }),
    } as unknown as RpcClient;
    const viewer = {
      forPlugin: () => ({ listDashboards: async () => ({ dashboards: [{ title: "Mine", tags: [] }] }) }),
    } as unknown as RpcClient;
    const dto = await saved.resolve({
      context: { systemIds: [], rpcClient: service, userClient: viewer, systemNames: new Map(), locale: "en", environment: "production" },
    });
    expect(JSON.stringify(dto)).toContain("Mine");
    expect(JSON.stringify(dto)).not.toContain("PRIVATE");
  });
});
