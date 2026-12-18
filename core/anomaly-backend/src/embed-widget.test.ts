import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend-api";

import {
  ANOMALIES_OVERVIEW_CAP,
  ANOMALY_SYSTEM_ID_CHUNK,
  registerAnomalyEmbedWidgets,
} from "./embed-widget";

function widget(id: string): EmbedWidgetRegistration {
  const widgets: EmbedWidgetRegistration[] = [];
  registerAnomalyEmbedWidgets({
    register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
  } as unknown as WidgetExtensionPoint);
  const found = widgets.find((entry) => entry.id === id);
  if (!found) throw new Error(`${id} not registered`);
  return found;
}

const row = (id: string, systemId: string, day: number, kind = "spike") => ({
  id,
  systemId,
  kind,
  fieldPath: "latency.responseTimeMs",
  startedAt: new Date(2026, 11, day).toISOString(),
});

function fakeRpc() {
  const pageCalls: Array<{ systemIds: string[]; states: string[]; suppression: string; limit: number }> = [];
  const countCalls: string[][] = [];
  const rpc = {
    forPlugin: (def: { pluginId?: string }) =>
      def.pluginId === "anomaly"
        ? {
            getAnomalyCounts: async ({ systemIds }: { systemIds: string[] }) => {
              countCalls.push(systemIds);
              return { active: systemIds.length, suspicious: 0, suppressed: 0 };
            },
            listAnomaliesPage: async (input: { systemIds: string[]; states: string[]; suppression: string; limit: number }) => {
              pageCalls.push(input);
              return {
                items: [row("1", "a", 3), row("2", "b", 5, "drift"), row("3", "outside", 9)],
                nextCursor: null,
              };
            },
          }
        : {
            listSystems: async () => ({
              systems: [
                { id: "a", name: "Alpha" },
                { id: "b", name: "Bravo" },
                { id: "outside", name: "Outside" },
              ],
            }),
          },
  } as unknown as RpcClient;
  return { rpc, pageCalls, countCalls };
}

const ctx = (systemIds: string[], rpcClient: RpcClient) => ({
  context: { systemIds, rpcClient, userClient: rpcClient, systemNames: new Map(), locale: "en", environment: "production" },
});

describe("anomaly embed widgets", () => {
  it("declares the overview as instance-scope home and the section on entity-section", () => {
    expect(widget("anomaly.activeOverview")).toMatchObject({ surface: "home", scope: "instance" });
    expect(widget("anomaly.activeSection")).toMatchObject({ surface: "entity-section" });
  });

  it("is empty and makes no call without systems", async () => {
    const { rpc, pageCalls, countCalls } = fakeRpc();
    const empty = { context: { systemIds: [], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" } };
    expect(await widget("anomaly.activeOverview").resolve(empty)).toEqual({
      active: 0,
      anomalies: [],
    });
    expect(pageCalls).toHaveLength(0);
    expect(countCalls).toHaveLength(0);
  });

  it("queries only the given ids, lists newest first, drops rows of other systems", async () => {
    const { rpc, pageCalls } = fakeRpc();
    const w = widget("anomaly.activeOverview");
    const dto = (await w.resolve(ctx(["a", "b"], rpc))) as {
      active: number;
      anomalies: Array<{ title: string; system?: string; badge?: string }>;
    };
    expect(pageCalls).toEqual([
      { systemIds: ["a", "b"], states: ["anomaly"], suppression: "active", limit: ANOMALIES_OVERVIEW_CAP },
    ]);
    expect(dto.active).toBe(2);
    expect(dto.anomalies.map((a) => a.system)).toEqual(["Bravo", "Alpha"]);
    expect(dto.anomalies[0]).toMatchObject({ title: "Drift in response Time Ms", badge: "Drift" });
    expect(JSON.stringify(dto)).not.toContain("Outside");
    expect(w.dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("chunks big id lists by 200, one pair of calls per chunk", async () => {
    const { rpc, pageCalls, countCalls } = fakeRpc();
    const ids = Array.from({ length: ANOMALY_SYSTEM_ID_CHUNK * 2 + 1 }, (_, i) => `s${i}`);
    await widget("anomaly.activeOverview").resolve(ctx(ids, rpc));
    expect(pageCalls.map((call) => call.systemIds.length)).toEqual([200, 200, 1]);
    expect(countCalls.map((call) => call.length)).toEqual([200, 200, 1]);
  });
});

describe("anomaly widgets read as the viewer, never with the service client", () => {
  function counting(items: ReturnType<typeof row>[], { deny = false } = {}) {
    let calls = 0;
    const inputs: Array<Record<string, unknown>> = [];
    const client = {
      forPlugin: (def: { pluginId?: string }) => {
        calls += 1;
        return def.pluginId === "anomaly"
          ? {
              getAnomalyCounts: async () => {
                if (deny) throw new Error("FORBIDDEN");
                return { active: items.length, suspicious: 0, suppressed: 0 };
              },
              listAnomaliesPage: async (input: Record<string, unknown>) => {
                inputs.push(input);
                if (deny) throw new Error("FORBIDDEN");
                return { items, nextCursor: null };
              },
            }
          : { listSystems: async () => ({ systems: [{ id: "a", name: "Alpha" }, { id: "b", name: "Bravo" }] }) };
      },
    } as unknown as RpcClient;
    return { client, calls: () => calls, inputs };
  }

  for (const id of ["anomaly.activeOverview", "anomaly.activeSection"]) {
    it(`${id}: lists the anomalies of the systems the viewer may read, never one the service client would add`, async () => {
      const service = counting([row("1", "a", 3), row("hidden", "b", 4)]);
      const viewer = counting([row("1", "a", 3)]);
      const dto = (await widget(id).resolve({
        context: { systemIds: ["a", "b"], rpcClient: service.client, userClient: viewer.client, systemNames: new Map(), locale: "en", environment: "production" },
      })) as { active: number; anomalies: Array<{ system?: string }> };
      expect(dto.active).toBe(1);
      expect(dto.anomalies.map((a) => a.system)).toEqual(["Alpha"]);
      expect(service.calls()).toBe(0);
    });

    it(`${id}: a viewer without the anomaly read rule is denied, not shown "no anomalies"`, async () => {
      const denied = counting([], { deny: true });
      await expect(
        widget(id).resolve({
          context: { systemIds: ["a"], rpcClient: denied.client, userClient: denied.client, systemNames: new Map(), locale: "en", environment: "production" },
        }),
      ).rejects.toThrow("FORBIDDEN");
    });
  }

  it("narrows to the environment the platform resolved, and counts the rows read (the counts read has no environment)", async () => {
    const viewer = counting([row("1", "a", 3), row("2", "a", 4)]);
    const dto = (await widget("anomaly.activeOverview").resolve({
      context: {
        systemIds: ["a"],
        rpcClient: viewer.client,
        userClient: viewer.client,
        systemNames: new Map(),
        locale: "en", environment: "production",
        environmentId: "env-prod",
      },
    })) as { active: number };
    expect(viewer.inputs[0]).toMatchObject({ environmentId: "env-prod", systemIds: ["a"] });
    expect(dto.active).toBe(2);
  });

  it("does not send an environment when the instance has none of that name", async () => {
    const viewer = counting([row("1", "a", 3)]);
    await widget("anomaly.activeOverview").resolve(ctx(["a"], viewer.client));
    expect(viewer.inputs[0]).not.toHaveProperty("environmentId");
  });
});
