import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend-api";

import { burnTone, burnTrend, registerSloEmbedWidgets } from "./embed-widget";

/** The SLO embed widgets render a human budget state, never a raw boolean. */

function widget(id: string): EmbedWidgetRegistration {
  const widgets: EmbedWidgetRegistration[] = [];
  const ext = {
    register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
  } as unknown as WidgetExtensionPoint;
  registerSloEmbedWidgets(ext);
  const found = widgets.find((entry) => entry.id === id);
  if (!found) throw new Error(`${id} not registered`);
  return found;
}

const rpcWith = ({
  systems,
}: {
  systems: Record<string, Array<{ status: { errorBudgetRemainingPercent: number; isBreaching: boolean } }>>;
}): RpcClient =>
  ({
    forPlugin: () => ({ getBulkObjectivesForSystems: async () => ({ systems }) }),
  }) as unknown as RpcClient;

describe("slo embed widgets", () => {
  it("renders Missed with a danger tone, never the raw boolean", async () => {
    const rpc = rpcWith({
      systems: { sys1: [{ status: { errorBudgetRemainingPercent: 0, isBreaching: true } }] },
    });
    const dto = (await widget("slo.budget").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { remainingPercent: number; items: Array<{ title: string; tone: string }> };

    expect(dto.remainingPercent).toBe(0);
    expect(dto.items[0]?.title).toBe("Missed");
    expect(dto.items[0]?.tone).toBe("danger");
    expect(JSON.stringify(dto)).not.toContain("isBreaching");
    expect(JSON.stringify(dto)).not.toContain("breaching");
  });

  it("renders On target when no objective is breaching", async () => {
    const rpc = rpcWith({
      systems: { sys1: [{ status: { errorBudgetRemainingPercent: 82, isBreaching: false } }] },
    });
    const dto = (await widget("slo.budgetHome").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { items: Array<{ title: string; tone: string }> };
    expect(dto.items[0]?.title).toBe("On target");
    expect(dto.items[0]?.tone).toBe("success");
  });

  it("says at risk once little downtime is left, like the SLO pages", async () => {
    const rpc = rpcWith({
      systems: { sys1: [{ status: { errorBudgetRemainingPercent: 5, isBreaching: false } }] },
    });
    const dto = await widget("slo.budget").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    });
    expect(dto).toMatchObject({ items: [{ title: "At risk", tone: "warning" }] });
  });

  it("returns an empty payload, never a 100% budget, when the linked systems define no objective", async () => {
    const rpc = rpcWith({ systems: {} });
    for (const id of ["slo.budget", "slo.budgetHome"]) {
      const dto = (await widget(id).resolve({
        context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
      })) as { remainingPercent: number | null; items: unknown[] };
      expect(dto.remainingPercent).toBeNull();
      expect(dto.items).toEqual([]);
    }
  });

  it("returns an empty payload when no system is linked", async () => {
    const rpc = rpcWith({ systems: {} });
    const dto = (await widget("slo.budget").resolve({
      context: { systemIds: [], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { remainingPercent: number | null; items: unknown[] };
    expect(dto.remainingPercent).toBeNull();
    expect(dto.items).toEqual([]);
  });
});

describe("slo.budgetOverview (instance scope)", () => {
  function overviewWidget(): EmbedWidgetRegistration {
    const widgets: EmbedWidgetRegistration[] = [];
    registerSloEmbedWidgets({
      register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
    } as unknown as WidgetExtensionPoint);
    const found = widgets.find((entry) => entry.id === "slo.budgetOverview");
    if (!found) throw new Error("not registered");
    return found;
  }
  const entry = (id: string, systemId: string, remaining: number, breaching: boolean) => ({
    objective: { id, systemId, target: 99.9, windowDays: 30, burnRateThresholds: { warningPercent: 50, criticalPercent: 80, fastBurnMultiplier: 2 } },
    status: {
      isBreaching: breaching,
      errorBudgetRemainingPercent: remaining,
      healthCheckConfigurationName: null,
    },
  });
  function fakeRpc() {
    const calls: string[][] = [];
    const rpc = {
      forPlugin: (def: { pluginId?: string }) =>
        def.pluginId === "slo"
          ? {
              getBulkObjectivesForSystems: async ({ systemIds }: { systemIds: string[] }) => {
                calls.push(systemIds);
                return {
                  systems: {
                    a: [entry("o1", "a", 80, false), entry("o2", "a", 10, false)],
                    b: [entry("o3", "b", -5, true)],
                  },
                };
              },
            }
          : {
              listSystems: async () => ({
                systems: [
                  { id: "a", name: "Alpha" },
                  { id: "b", name: "Bravo" },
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
    expect(overviewWidget().scope).toBe("instance");
    expect(overviewWidget().surface).toBe("home");
  });

  it("is empty and makes no call without systems", async () => {
    const { rpc, calls } = fakeRpc();
    expect(await overviewWidget().resolve(ctx([], rpc))).toEqual({
      total: 0,
      breaching: 0,
      objectives: [],
    });
    expect(calls).toHaveLength(0);
  });

  it("orders tightest first, labels the state and only keeps objectives of the given systems", async () => {
    const { rpc, calls } = fakeRpc();
    const w = overviewWidget();
    // "b" is not in the ids: its objective (returned by the fake anyway) is dropped.
    const dto = (await w.resolve(ctx(["a"], rpc))) as {
      total: number;
      breaching: number;
      objectives: Array<{ badge: string; remainingPercent: number; system?: string }>;
    };
    expect(calls).toEqual([["a"]]);
    expect(dto.total).toBe(2);
    expect(dto.breaching).toBe(0);
    expect(dto.objectives.map((o) => o.badge)).toEqual(["At risk", "On target"]);
    expect(dto.objectives[0]?.system).toBe("Alpha");
    expect(w.dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("counts breaching objectives and clamps a blown budget to 0", async () => {
    const { rpc } = fakeRpc();
    const dto = (await overviewWidget().resolve(ctx(["a", "b"], rpc))) as {
      breaching: number;
      objectives: Array<{ badge: string; remainingPercent: number }>;
    };
    expect(dto.breaching).toBe(1);
    expect(dto.objectives[0]).toMatchObject({ badge: "Missed", remainingPercent: 0 });
  });

  it("chunks big id lists", async () => {
    const { rpc, calls } = fakeRpc();
    const ids = Array.from({ length: 1500 }, (_, i) => `s${i}`);
    await overviewWidget().resolve(ctx(ids, rpc));
    expect(calls.map((call) => call.length)).toEqual([1000, 500]);
  });
});

describe("slo widgets read as the viewer, never with the service client", () => {
  const entry = (id: string, target: number, remaining: number) => ({
    objective: { id, systemId: "sys1", target, windowDays: 30, burnRateThresholds: { warningPercent: 50, criticalPercent: 80, fastBurnMultiplier: 2 } },
    status: {
      errorBudgetRemainingPercent: remaining,
      isBreaching: false,
      healthCheckConfigurationName: null,
      burnRate: 1,
    },
  });
  function counting(list: ReturnType<typeof entry>[]) {
    let calls = 0;
    const client = {
      forPlugin: (def: { pluginId?: string }) => {
        calls += 1;
        return def.pluginId === "slo"
          ? {
              getBulkObjectivesForSystems: async () => ({ systems: { sys1: list } }),
              getDailySnapshots: async () => ({ snapshots: [] }),
            }
          : { listSystems: async () => ({ systems: [{ id: "sys1", name: "Alpha" }] }) };
      },
    } as unknown as RpcClient;
    return { client, calls: () => calls };
  }
  const mine = entry("mine", 99.5, 60);
  const secret = entry("secret", 99.99, 5);

  for (const id of ["slo.budget", "slo.budgetHome", "slo.budgetOverview", "slo.burn"]) {
    it(`${id}: counts the objective the viewer may read and not the one they may not`, async () => {
      const service = counting([mine, secret]);
      const viewer = counting([mine]);
      const dto = await widget(id).resolve({
        context: {
          systemIds: ["sys1"],
          rpcClient: service.client,
          userClient: viewer.client,
          systemNames: new Map(),
          locale: "en", environment: "production",
        },
      });
      // The private objective is the tightest (5%): it would show if the service client were used.
      expect(JSON.stringify(dto)).not.toContain("99.99");
      expect(JSON.stringify(dto)).not.toMatch(/"remainingPercent":5[,}]/);
      expect(service.calls()).toBe(0);
      expect(viewer.calls()).toBeGreaterThan(0);
    });
  }
});

describe("slo.burn", () => {
  it("uses the SLO's own limit for too fast", () => {
    expect(burnTone({ burnRate: 3, isBreaching: false, fastBurnMultiplier: 5 })).toBe("warning");
    expect(burnTone({ burnRate: 5, isBreaching: false, fastBurnMultiplier: 5 })).toBe("danger");
  });

  it("tones a missed SLO as danger, at its limit and above as danger, above pace as warning, on pace as success", () => {
    expect(burnTone({ burnRate: 0.2, isBreaching: true, fastBurnMultiplier: 2 })).toBe("danger");
    expect(burnTone({ burnRate: 2, isBreaching: false, fastBurnMultiplier: 2 })).toBe("danger");
    expect(burnTone({ burnRate: 1.5, isBreaching: false, fastBurnMultiplier: 2 })).toBe("warning");
    expect(burnTone({ burnRate: 1, isBreaching: false, fastBurnMultiplier: 2 })).toBe("success");
    expect(burnTone({ burnRate: null, isBreaching: false, fastBurnMultiplier: 2 })).toBe("neutral");
  });

  it("derives the trend from the first and last burn rate of the snapshots", () => {
    expect(burnTrend({ burnRates: [] })).toBeNull();
    expect(burnTrend({ burnRates: [1] })).toBeNull();
    expect(burnTrend({ burnRates: [null, 1.2] })).toBeNull();
    expect(burnTrend({ burnRates: [1, 1.05] })).toBe("Steady");
    expect(burnTrend({ burnRates: [1, null, 1.6] })).toBe("Worsening");
    expect(burnTrend({ burnRates: [2, 1.4, 1.2] })).toBe("Improving");
    // The margin is 10% of the start but at least 0.1: tiny rates do not flap.
    expect(burnTrend({ burnRates: [0.02, 0.09] })).toBe("Steady");
  });

  it("lists at most 10 objectives, tightest first, with one snapshot read each, and passes the dtoSchema", async () => {
    const reads: string[] = [];
    const entries = Array.from({ length: 12 }, (_, i) => ({
      objective: { id: `o${i}`, systemId: "sys1", target: 99.9, windowDays: 30, burnRateThresholds: { warningPercent: 50, criticalPercent: 80, fastBurnMultiplier: 2 } },
      status: {
        errorBudgetRemainingPercent: 100 - i * 5,
        isBreaching: false,
        healthCheckConfigurationName: null,
        burnRate: i === 0 ? 2.1 : 0.5,
      },
    }));
    const client = {
      forPlugin: () => ({
        getBulkObjectivesForSystems: async () => ({ systems: { sys1: entries } }),
        getDailySnapshots: async ({ objectiveId }: { objectiveId: string }) => {
          reads.push(objectiveId);
          return {
            snapshots: [
              { date: new Date("2026-12-10"), burnRate: 1 },
              { date: new Date("2026-12-16"), burnRate: 2.1 },
            ],
          };
        },
      }),
    } as unknown as RpcClient;
    const w = widget("slo.burn");
    const dto = (await w.resolve({
      context: { systemIds: ["sys1"], rpcClient: client, userClient: client, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { objectives: Array<{ remainingPercent: number; burnRate: number; label: string; trend: string; tone: string }> };
    expect(dto.objectives).toHaveLength(10);
    expect(reads).toHaveLength(10);
    expect(dto.objectives.map((o) => o.remainingPercent)).toEqual([45, 50, 55, 60, 65, 70, 75, 80, 85, 90]);
    expect(w.dtoSchema.safeParse(dto).success).toBe(true);
    expect(w.surface).toBe("entity-section");
    expect(w.scope ?? "viewer").toBe("viewer");
  });
});
