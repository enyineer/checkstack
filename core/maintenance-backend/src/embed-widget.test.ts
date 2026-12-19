import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend-api";

import {
  MAINTENANCE_OVERVIEW_CAP,
  registerMaintenanceEmbedWidgets,
} from "./embed-widget";

const MIN = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MIN);
const ahead = (minutes: number) => new Date(Date.now() + minutes * MIN);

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
              // The service answers the EFFECTIVE status (effective-status.ts).
              status: "in_progress",
              startAt: ago(10),
              endAt: ahead(50),
            },
            {
              id: "m2",
              title: "Postgres upgrade",
              status: "completed",
              startAt: ago(60 * 24 * 10),
              endAt: ago(60 * 24 * 10 - 120),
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
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { windows: Array<{ title: string; system: string; status: string; at: string }> };

    // Completed windows are dropped.
    expect(dto.windows).toHaveLength(1);
    expect(dto.windows[0]?.status).toBe("In progress");
    expect(dto.windows[0]?.system).toBe("checkout-api");
    expect(new Date(dto.windows[0]?.at ?? "").getTime()).toBeLessThan(Date.now());
    expect(JSON.stringify(dto)).not.toContain("in_progress");
    expect(JSON.stringify(dto)).not.toContain("sys1");
  });

  it("home lists the same windows with the system name", async () => {
    const dto = (await widget("maintenance.upcomingHome").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { windows: Array<{ system: string }> };
    expect(dto.windows[0]?.system).toBe("checkout-api");
  });

  it("returns no windows when no system is linked", async () => {
    for (const id of ["maintenance.forEntity", "maintenance.upcomingHome"]) {
      const dto = (await widget(id).resolve({
        context: { systemIds: [], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
      })) as { windows: unknown[] };
      expect(dto.windows).toEqual([]);
    }
  });
});

describe("maintenance.overview (instance scope)", () => {
  /** A window starting `startMin` minutes from now (negative = already started). */
  const win = (id: string, status: string, startMin: number, systemIds: string[], lengthMin = 120) => ({
    id,
    title: `Window ${id}`,
    status,
    startAt: ahead(startMin),
    endAt: ahead(startMin + lengthMin),
    systemIds,
  });
  function fakeRpc() {
    const calls: string[][] = [];
    const client = {
      forPlugin: (def: { pluginId?: string }) =>
        def.pluginId === "maintenance"
          ? {
              getBulkMaintenancesForSystems: async ({ systemIds }: { systemIds: string[] }) => {
                calls.push(systemIds);
                return {
                  maintenances: {
                    a: [win("1", "scheduled", 2880, ["a", "secret"]), win("4", "completed", -4000, ["a"])],
                    b: [win("1", "scheduled", 2880, ["a", "secret"]), win("2", "in_progress", -30, ["b"]), win("3", "scheduled", 10, ["b"])],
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
    return { client, calls };
  }
  const ctx = (systemIds: string[], rpcClient: RpcClient) => ({
    context: { systemIds, rpcClient, userClient: rpcClient, systemNames: new Map(), locale: "en", environment: "production" },
  });

  it("is instance scope on the home surface", () => {
    expect(widget("maintenance.overview").scope).toBe("instance");
    expect(widget("maintenance.overview").surface).toBe("home");
  });

  it("is empty and makes no call without systems", async () => {
    const { client, calls } = fakeRpc();
    expect(await widget("maintenance.overview").resolve(ctx([], client))).toEqual({
      active: 0,
      upcoming: 0,
      windows: [],
    });
    expect(calls).toHaveLength(0);
  });

  it("counts and orders in progress first then soonest, deduped, without names outside the ids", async () => {
    const { client, calls } = fakeRpc();
    const w = widget("maintenance.overview");
    const dto = (await w.resolve(ctx(["a", "b"], client))) as {
      active: number;
      upcoming: number;
      windows: Array<{ title: string; status: string; systems: string[] }>;
    };
    expect(calls).toEqual([["a", "b"]]);
    expect(dto.active).toBe(1);
    expect(dto.upcoming).toBe(2);
    expect(dto.windows.map((row) => row.title)).toEqual(["Window 2", "Window 3", "Window 1"]);
    expect(dto.windows[0]?.status).toBe("In progress");
    expect(dto.windows[2]?.systems).toEqual(["Alpha"]);
    expect(JSON.stringify(dto)).not.toContain("Secret");
    expect(w.dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("chunks big id lists", async () => {
    const { client, calls } = fakeRpc();
    const ids = Array.from({ length: 1001 }, (_, i) => `s${i}`);
    await widget("maintenance.overview").resolve(ctx(ids, client));
    expect(calls.map((call) => call.length)).toEqual([1000, 1]);
  });
});

describe("maintenance widgets: the service's effective status and caps", () => {
  const rpcWith = (maintenances: Record<string, unknown[]>) =>
    ({
      forPlugin: (def: { pluginId?: string }) =>
        def.pluginId === "maintenance"
          ? { getBulkMaintenancesForSystems: async () => ({ maintenances }) }
          : { listSystems: async () => ({ systems: [{ id: "a", name: "Alpha" }] }) },
    }) as unknown as RpcClient;
  const ctx = (rpcClient: RpcClient) => ({
    context: { systemIds: ["a"], rpcClient, userClient: rpcClient, systemNames: new Map(), locale: "en", environment: "production" },
  });
  const row = (id: string, status: string, startMin: number, lengthMin: number) => ({
    id,
    title: `W${id}`,
    status,
    startAt: ahead(startMin),
    endAt: ahead(startMin + lengthMin),
    systemIds: ["a"],
  });

  it("takes the status from the service (already effective): in_progress and scheduled are listed", async () => {
    const dto = (await widget("maintenance.overview").resolve(
      ctx(rpcWith({ a: [row("1", "in_progress", -10, 60), row("2", "scheduled", 120, 60)] })),
    )) as { active: number; upcoming: number; windows: Array<{ title: string; status: string }> };
    expect(dto.windows.map((w) => [w.title, w.status])).toEqual([
      ["W1", "In progress"],
      ["W2", "Scheduled"],
    ]);
    expect(dto.active).toBe(1);
    expect(dto.upcoming).toBe(1);
  });

  it("does not re-derive: a closed window is dropped and the clock is never consulted", async () => {
    // The service already reads an elapsed window as completed; the widget must
    // trust that status, whatever the dates say (here an in_progress status is
    // kept even though its dates are in the past, proving no local derivation).
    const dto = (await widget("maintenance.overview").resolve(
      ctx(
        rpcWith({
          a: [
            row("1", "completed", -10, 60),
            row("2", "cancelled", -10, 60),
            row("3", "in_progress", -300, 60),
          ],
        }),
      ),
    )) as { windows: Array<{ title: string; status: string }> };
    expect(dto.windows.map((w) => [w.title, w.status])).toEqual([["W3", "In progress"]]);
  });

  it("the entity and home widgets list by the same service status", async () => {
    for (const id of ["maintenance.forEntity", "maintenance.upcomingHome"]) {
      const dto = (await widget(id).resolve(
        ctx(rpcWith({ a: [row("1", "in_progress", -10, 60), row("2", "completed", -10, 60)] })),
      )) as { windows: Array<{ title: string }> };
      expect(dto.windows.map((w) => w.title)).toEqual(["W1"]);
    }
  });

  it("caps the overview at 50 windows, counts them all, and reports truncation", async () => {
    const many = Array.from({ length: MAINTENANCE_OVERVIEW_CAP + 10 }, (_, i) =>
      row(String(i), "scheduled", 10 + i, 30),
    );
    const w = widget("maintenance.overview");
    const dto = (await w.resolve(ctx(rpcWith({ a: many })))) as {
      active: number;
      upcoming: number;
      windows: unknown[];
    };
    expect(dto.windows).toHaveLength(MAINTENANCE_OVERVIEW_CAP);
    expect(dto.upcoming).toBe(MAINTENANCE_OVERVIEW_CAP + 10);
    expect(w.isTruncated?.(dto)).toBe(true);
    expect(w.dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("is not truncated when every window is listed", async () => {
    const w = widget("maintenance.overview");
    const dto = (await w.resolve(ctx(rpcWith({ a: [row("1", "scheduled", 10, 30)] })))) as {
      windows: unknown[];
    };
    expect(w.isTruncated?.(dto as never)).toBe(false);
  });
});

describe("maintenance widgets read as the viewer, never with the service client", () => {
  /** A client that records every call: the service client must never be used. */
  function counting(maintenances: Record<string, unknown[]>) {
    let calls = 0;
    const client = {
      forPlugin: (def: { pluginId?: string }) => {
        calls += 1;
        return def.pluginId === "maintenance"
          ? { getBulkMaintenancesForSystems: async () => ({ maintenances }) }
          : { listSystems: async () => ({ systems: [{ id: "a", name: "Alpha" }] }) };
      },
    } as unknown as RpcClient;
    return { client, calls: () => calls };
  }
  const mine = { id: "mine", title: "Team maintenance", status: "in_progress", startAt: ago(5), endAt: ahead(30), systemIds: ["a"] };
  const secret = { id: "secret", title: "PRIVATE other team maintenance", status: "in_progress", startAt: ago(5), endAt: ahead(30), systemIds: ["a"] };

  for (const id of ["maintenance.forEntity", "maintenance.upcomingHome", "maintenance.overview"]) {
    it(`${id}: shows the window the viewer may read and not the team-private one they may not`, async () => {
      // The service client sees both; the viewer's own read already dropped the private one.
      const service = counting({ a: [mine, secret] });
      const viewer = counting({ a: [mine] });
      const dto = await widget(id).resolve({
        context: {
          systemIds: ["a"],
          rpcClient: service.client,
          userClient: viewer.client,
          systemNames: new Map(),
          locale: "en", environment: "production",
        },
      });
      expect(JSON.stringify(dto)).toContain("Team maintenance");
      expect(JSON.stringify(dto)).not.toContain("PRIVATE");
      expect(service.calls()).toBe(0);
      expect(viewer.calls()).toBeGreaterThan(0);
    });
  }
});
