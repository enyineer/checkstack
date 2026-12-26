import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend-api";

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
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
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
      context: { systemIds: [], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { incidents: unknown[] };
    expect(dto.incidents).toEqual([]);
  });
});

describe("incident.activeOverview (instance scope)", () => {
  function overview(): EmbedWidgetRegistration {
    const widgets: EmbedWidgetRegistration[] = [];
    registerIncidentEmbedWidgets({
      register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
    } as unknown as WidgetExtensionPoint);
    const found = widgets.find((entry) => entry.id === "incident.activeOverview");
    if (!found) throw new Error("not registered");
    return found;
  }
  const incident = (id: string, severity: string, status: string, day: number, systemIds: string[]) => ({
    id,
    title: `Incident ${id}`,
    severity,
    status,
    createdAt: new Date(2026, 11, day),
    systemIds,
  });
  function fakeRpc() {
    const calls: string[][] = [];
    const rpc = {
      forPlugin: (def: { pluginId?: string }) =>
        def.pluginId === "incident"
          ? {
              getBulkIncidentsForSystems: async ({ systemIds }: { systemIds: string[] }) => {
                calls.push(systemIds);
                return {
                  incidents: {
                    a: [incident("1", "minor", "investigating", 1, ["a", "secret"])],
                    b: [
                      incident("1", "minor", "investigating", 1, ["a", "secret"]),
                      incident("2", "critical", "identified", 2, ["b"]),
                      incident("3", "major", "resolved", 3, ["b"]),
                    ],
                  },
                };
              },
            }
          : {
              listSystems: async () => ({
                systems: [
                  { id: "a", name: "Alpha" },
                  { id: "b", name: "Bravo" },
                  { id: "secret", name: "Secret" },
                ],
              }),
            },
    } as unknown as RpcClient;
    return { rpc, calls };
  }
  const ctx = (systemIds: string[], rpcClient: RpcClient) => ({
    context: { systemIds, rpcClient, userClient: rpcClient, systemNames: new Map(), locale: "en", environment: "production" },
  });

  it("is instance scope on the home surface", () => {
    expect(overview().scope).toBe("instance");
    expect(overview().surface).toBe("home");
  });

  it("is empty and makes no call without systems", async () => {
    const { rpc, calls } = fakeRpc();
    expect(await overview().resolve(ctx([], rpc))).toEqual({ active: 0, incidents: [] });
    expect(calls).toHaveLength(0);
  });

  it("lists unresolved incidents once, worst first, never naming a system outside the given ids", async () => {
    const { rpc, calls } = fakeRpc();
    const w = overview();
    const dto = (await w.resolve(ctx(["a", "b"], rpc))) as {
      active: number;
      incidents: Array<{ title: string; severity: string; systems: string[]; href: string }>;
    };
    expect(calls).toEqual([["a", "b"]]);
    expect(dto.active).toBe(2);
    expect(dto.incidents.map((row) => row.title)).toEqual(["Incident 2", "Incident 1"]);
    expect(dto.incidents[0]?.severity).toBe("Critical");
    expect(dto.incidents[1]?.systems).toEqual(["Alpha"]);
    expect(JSON.stringify(dto)).not.toContain("Secret");
    expect(dto.incidents[0]?.href.startsWith("/")).toBe(true);
    expect(w.dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("chunks big id lists", async () => {
    const { rpc, calls } = fakeRpc();
    const ids = Array.from({ length: 2100 }, (_, i) => `s${i}`);
    await overview().resolve(ctx(ids, rpc));
    expect(calls.map((call) => call.length)).toEqual([1000, 1000, 100]);
  });
});

describe("incident widgets read as the viewer, never with the service client", () => {
  function counting(incidents: Record<string, unknown[]>) {
    let calls = 0;
    const client = {
      forPlugin: (def: { pluginId?: string }) => {
        calls += 1;
        return def.pluginId === "incident"
          ? { getBulkIncidentsForSystems: async () => ({ incidents }) }
          : { listSystems: async () => ({ systems: [{ id: "sys1", name: "Alpha" }] }) };
      },
    } as unknown as RpcClient;
    return { client, calls: () => calls };
  }
  const base = { severity: "minor", status: "investigating", createdAt: new Date("2026-12-12T05:50:00.000Z"), systemIds: ["sys1"] };
  const mine = { ...base, id: "mine", title: "Team incident" };
  const secret = { ...base, id: "secret", title: "PRIVATE other team incident" };

  for (const id of ["incident.open", "incident.activeOverview"]) {
    it(`${id}: shows the incident the viewer may read and not the team-private one they may not`, async () => {
      // The service client would return both; the viewer's own read drops the private one.
      const service = counting({ sys1: [mine, secret] });
      const viewer = counting({ sys1: [mine] });
      const dto = await (id === "incident.open" ? widget() : overviewWidget(id)).resolve({
        context: {
          systemIds: ["sys1"],
          rpcClient: service.client,
          userClient: viewer.client,
          systemNames: new Map(),
          locale: "en", environment: "production",
        },
      });
      expect(JSON.stringify(dto)).toContain("Team incident");
      expect(JSON.stringify(dto)).not.toContain("PRIVATE");
      expect(service.calls()).toBe(0);
      expect(viewer.calls()).toBeGreaterThan(0);
    });

    it(`${id}: a denied viewer is denied, never shown an empty list`, async () => {
      const denied = {
        forPlugin: () => ({
          getBulkIncidentsForSystems: async () => {
            throw new Error("FORBIDDEN");
          },
        }),
      } as unknown as RpcClient;
      await expect(
        (id === "incident.open" ? widget() : overviewWidget(id)).resolve({
          context: { systemIds: ["sys1"], rpcClient: denied, userClient: denied, systemNames: new Map(), locale: "en", environment: "production" },
        }),
      ).rejects.toThrow("FORBIDDEN");
    });
  }

  function overviewWidget(id: string): EmbedWidgetRegistration {
    const widgets: EmbedWidgetRegistration[] = [];
    registerIncidentEmbedWidgets({
      register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
    } as unknown as WidgetExtensionPoint);
    const found = widgets.find((entry) => entry.id === id);
    if (!found) throw new Error("not registered");
    return found;
  }
});
