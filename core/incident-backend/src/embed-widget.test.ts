import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend";

import { registerIncidentEmbedWidgets } from "./embed-widget";

/** The incident embed widget renders human words, never the raw enum. */

function widget(): EmbedWidgetRegistration {
  const widgets: EmbedWidgetRegistration[] = [];
  const ext = {
    register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
  } as unknown as WidgetExtensionPoint;
  registerIncidentEmbedWidgets(ext);
  const found = widgets.find((entry) => entry.id === "incident.open");
  if (!found) throw new Error("incident.open not registered");
  return found;
}

describe("incident embed widget", () => {
  it("renders human status and severity words, never the raw enum", async () => {
    const rpc = {
      forPlugin: () => ({
        getBulkIncidentsForSystems: async () => ({
          incidents: {
            sys1: [
              {
                id: "inc1",
                title: "Checkout returning 5xx",
                severity: "major",
                status: "identified",
                createdAt: new Date("2026-12-12T05:50:00.000Z"),
              },
              {
                id: "inc2",
                title: "Search latency",
                severity: "minor",
                status: "resolved",
                createdAt: new Date("2026-12-12T05:00:00.000Z"),
              },
            ],
          },
        }),
      }),
    } as unknown as RpcClient;

    const dto = (await widget().resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
    })) as { incidents: Array<{ title: string; severity: string; status: string; at: string }> };

    // Resolved incidents are dropped; the open one carries human words.
    expect(dto.incidents).toHaveLength(1);
    expect(dto.incidents[0]?.status).toBe("Identified");
    expect(dto.incidents[0]?.severity).toBe("Major");
    expect(dto.incidents[0]?.at).toBe("2026-12-12T05:50:00.000Z");
    for (const raw of ["identified", "investigating", "major", "minor", "critical"]) {
      expect(JSON.stringify(dto)).not.toContain(`"${raw}"`);
    }
  });

  it("is empty when nothing is linked", async () => {
    const rpc = { forPlugin: () => ({}) } as unknown as RpcClient;
    const dto = (await widget().resolve({
      context: { systemIds: [], rpcClient: rpc, environment: "production" },
    })) as { incidents: unknown[] };
    expect(dto.incidents).toEqual([]);
  });
});
