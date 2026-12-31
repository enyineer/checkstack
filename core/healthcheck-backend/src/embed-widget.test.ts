import { describe, expect, it } from "bun:test";
import { ORPCError } from "@orpc/server";

import type { RpcClient } from "@checkstack/backend-api";

import {
  SYSTEMS_OVERVIEW_CAP,
  registerHealthcheckEmbedWidgets,
} from "./embed-widget";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend-api";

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
  getIssues = async () => ({ groups: [], failedSources: [] }),
}: {
  statuses: Record<string, unknown>;
  systems?: Array<{ id: string; name: string }>;
  getIssues?: () => Promise<{ groups: unknown[]; failedSources: string[] }>;
}): RpcClient {
  const clients: Record<string, unknown> = {
    triage: { getIssues },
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
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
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
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { items: Array<{ badge: string; tone: string }> };
    expect(dto.items[0]?.badge).toBe("No data");
    expect(dto.items[0]?.tone).toBe("neutral");
  });

  it("health shows a clear empty state when nothing is linked", async () => {
    const rpc = fakeRpc({ statuses: {} });
    const dto = (await widget("healthcheck.health").resolve({
      context: { systemIds: [], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { items: Array<{ badge: string }> };
    expect(dto.items[0]?.badge).toBe("No linked system");
  });

  it("checks gives no run time for a check that never ran", async () => {
    const rpc = fakeRpc({
      statuses: {
        sys1: { status: "healthy", checkStatuses: [{ configurationName: "New", status: "healthy" }] },
      },
    });
    const dto = (await widget("healthcheck.checks").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { checks: Array<Record<string, unknown>> };
    expect(dto.checks).toEqual([{ check: "New", result: expect.any(String) }]);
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
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { checks: Array<{ check: string; result: string; at: string }> };

    expect(dto.checks.map((entry) => entry.check)).toEqual([
      "HTTP /healthz",
      "Checkout flow",
    ]);
    expect(dto.checks.map((entry) => entry.result)).toEqual(["Up", "Down"]);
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
      context: { systemIds: ["sys1"], rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { runs: Array<{ system: string; result: string; at: string }> };

    expect(dto.runs[0]?.system).toBe("checkout-api");
    expect(dto.runs[0]?.result).toBe("Passed");
    expect(JSON.stringify(dto)).not.toContain("sys1");
  });
});

describe("open issues count for the status", () => {
  const healthy = {
    status: "healthy",
    checkStatuses: [{ configurationName: "c", status: "healthy" }],
  };
  const group = ({
    systemId,
    status,
    kindReason,
    downstream = [],
  }: {
    systemId: string;
    status: string | null;
    kindReason: string;
    downstream?: Array<{ systemId: string; status: string }>;
  }) => ({
    systemId,
    status,
    downstream,
    issues: [{ kindReason, title: "Secret title", status }],
  });
  const resolveWith = ({
    id,
    getIssues,
    systemIds = ["a"],
    statuses = { a: healthy },
  }: {
    id: string;
    getIssues: () => Promise<{ groups: unknown[]; failedSources: string[] }>;
    systemIds?: string[];
    statuses?: Record<string, unknown>;
  }) => {
    const rpc = fakeRpc({ statuses, getIssues });
    return widget(id).resolve({
      context: { systemIds, rpcClient: rpc, userClient: rpc, systemNames: new Map(), locale: "en", environment: "production" },
    });
  };
  const incident = group({ systemId: "a", status: "down", kindReason: "Open incident" });

  it("a system with green checks and an open incident is Down, with the reason", async () => {
    const dto = await resolveWith({
      id: "healthcheck.health",
      getIssues: async () => ({ groups: [incident], failedSources: [] }),
    });
    expect(dto).toEqual({
      items: [
        { badge: "Down", title: "Open incident. 1 of 1 checks passing", tone: "danger" },
      ],
    });
  });

  it("so is one without any check, and a minor issue changes nothing", async () => {
    expect(
      await resolveWith({
        id: "healthcheck.healthSection",
        getIssues: async () => ({ groups: [incident], failedSources: [] }),
        statuses: {},
      }),
    ).toMatchObject({ items: [{ badge: "Down" }] });
    expect(
      await resolveWith({
        id: "healthcheck.healthSection",
        getIssues: async () => ({
          groups: [group({ systemId: "a", status: null, kindReason: "Open incident" })],
          failedSources: [],
        }),
      }),
    ).toMatchObject({ items: [{ badge: "Up", title: "1 of 1 checks passing" }] });
  });

  it("the fleet counts maintenances and systems affected through another one", async () => {
    const dto = await resolveWith({
      id: "healthcheck.fleetHealth",
      systemIds: ["a", "b", "c"],
      statuses: { a: healthy, b: healthy, c: healthy },
      getIssues: async () => ({
        groups: [
          group({
            systemId: "a",
            status: "maintenance",
            kindReason: "Active maintenance",
            downstream: [{ systemId: "b", status: "degraded" }],
          }),
        ],
        failedSources: [],
      }),
    });
    expect(dto).toMatchObject({ counts: { up: 1, maintenance: 1, degraded: 1 } });
  });

  it("a viewer who may not read issues sees the checks' health; an error is not all clear", async () => {
    expect(
      await resolveWith({
        id: "healthcheck.health",
        getIssues: async () => {
          throw new ORPCError("FORBIDDEN");
        },
      }),
    ).toMatchObject({ items: [{ badge: "Up" }] });
    await expect(
      resolveWith({
        id: "healthcheck.health",
        getIssues: async () => {
          throw new Error("triage unavailable");
        },
      }),
    ).rejects.toThrow("triage unavailable");
  });

  it("no widget says Up when one source of issues could not be read", async () => {
    for (const id of ["health", "healthSection", "fleetHealth", "systemsOverview"]) {
      await expect(
        resolveWith({
          id: `healthcheck.${id}`,
          getIssues: async () => ({ groups: [], failedSources: ["incident"] }),
        }),
      ).rejects.toThrow("incident");
    }
  });

  it("a system affected only through another one says so", async () => {
    const dto = await resolveWith({
      id: "healthcheck.health",
      getIssues: async () => ({
        groups: [
          group({
            systemId: "other",
            status: "down",
            kindReason: "Open incident",
            downstream: [{ systemId: "a", status: "down" }],
          }),
        ],
        failedSources: [],
      }),
    });
    expect(dto).toMatchObject({
      items: [{ badge: "Down", title: "Affected by another system. 1 of 1 checks passing" }],
    });
  });
});

describe("healthcheck instance overview widgets", () => {
  /** A client recording which system ids each bulk call asked for. */
  function recording({ statuses, systems }: { statuses: Record<string, unknown>; systems: Array<{ id: string; name: string }> }) {
    const calls: string[][] = [];
    const rpc = {
      forPlugin: (def: { pluginId?: string }) =>
        def.pluginId === "healthcheck"
          ? {
              getBulkSystemHealthStatus: async ({ systemIds }: { systemIds: string[] }) => {
                calls.push(systemIds);
                return { statuses: Object.fromEntries(systemIds.filter((id) => id in statuses).map((id) => [id, statuses[id]])) };
              },
            }
          : { listSystems: async () => ({ systems }), getIssues: async () => ({ groups: [], failedSources: [] }) },
    } as unknown as RpcClient;
    return { rpc, calls };
  }
  const ctx = (systemIds: string[], rpcClient: RpcClient) => ({
    context: { systemIds, rpcClient, userClient: rpcClient, systemNames: new Map(), locale: "en", environment: "production" },
  });
  const status = (state: string) => ({
    status: state,
    checkStatuses: [{ status: state, configurationName: "c" }, { status: "healthy", configurationName: "d" }],
  });

  it("are instance scope on the home surface", () => {
    for (const id of ["healthcheck.fleetHealth", "healthcheck.systemsOverview"]) {
      expect(widget(id).scope).toBe("instance");
      expect(widget(id).surface).toBe("home");
    }
  });

  it("fleetHealth counts statuses over only the given systems, a missing answer is nodata", async () => {
    const { rpc, calls } = recording({
      statuses: { a: status("healthy"), b: status("unhealthy"), c: status("degraded") },
      systems: [],
    });
    const dto = await widget("healthcheck.fleetHealth").resolve(ctx(["a", "b", "c", "z"], rpc));
    expect(calls).toEqual([["a", "b", "c", "z"]]);
    expect(dto).toEqual({
      total: 4,
      counts: { up: 1, degraded: 1, down: 1, maintenance: 0, paused: 0, nodata: 1 },
    });
    expect(widget("healthcheck.fleetHealth").dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("fleetHealth is empty and makes no call without systems", async () => {
    const { rpc, calls } = recording({ statuses: {}, systems: [] });
    const dto = await widget("healthcheck.fleetHealth").resolve(ctx([], rpc));
    expect(dto).toMatchObject({ total: 0 });
    expect(calls).toHaveLength(0);
  });

  it("fleetHealth chunks big id lists (1000 per call)", async () => {
    const { rpc, calls } = recording({ statuses: {}, systems: [] });
    const ids = Array.from({ length: 2300 }, (_, i) => `s${i}`);
    await widget("healthcheck.fleetHealth").resolve(ctx(ids, rpc));
    expect(calls.map((call) => call.length)).toEqual([1000, 1000, 300]);
  });

  it("systemsOverview lists worst first then by name with path-style hrefs and human labels", async () => {
    const { rpc } = recording({
      statuses: { a: status("healthy"), b: status("unhealthy"), c: status("healthy") },
      systems: [
        { id: "a", name: "Zulu" },
        { id: "b", name: "Bravo" },
        { id: "c", name: "Alpha" },
        { id: "outside", name: "Outside" },
      ],
    });
    const wid = widget("healthcheck.systemsOverview");
    const dto = (await wid.resolve(ctx(["a", "b", "c"], rpc))) as {
      total: number;
      systems: Array<{ name: string; status: string; statusLabel: string; href: string }>;
    };
    expect(dto.systems.map((row) => row.name)).toEqual(["Bravo", "Alpha", "Zulu"]);
    expect(dto.systems[0]?.status).toBe("down");
    expect(dto.systems[0]?.statusLabel).not.toBe("down");
    expect(dto.systems[0]?.href.startsWith("/")).toBe(true);
    expect(dto.systems.map((row) => row.name)).not.toContain("Outside");
    expect(wid.dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("systemsOverview caps the list, keeps the total and flags truncation", async () => {
    const ids = Array.from({ length: SYSTEMS_OVERVIEW_CAP + 30 }, (_, i) => `s${i}`);
    const { rpc } = recording({ statuses: {}, systems: ids.map((id) => ({ id, name: id })) });
    const wid = widget("healthcheck.systemsOverview");
    const dto = (await wid.resolve(ctx(ids, rpc))) as { total: number; systems: unknown[] };
    expect(dto.systems).toHaveLength(SYSTEMS_OVERVIEW_CAP);
    expect(dto.total).toBe(ids.length);
    expect(wid.isTruncated?.(dto)).toBe(true);
  });
});

describe("healthcheck widgets: environment", () => {
  const slice = (state: string) => ({
    status: state,
    checkStatuses: [{ status: state, configurationName: "c" }],
  });
  function matrix() {
    const calls = { status: 0, matrix: 0 };
    const rpc = {
      forPlugin: (def: { pluginId?: string }) =>
        def.pluginId === "healthcheck"
          ? {
              getBulkSystemHealthStatus: async () => {
                calls.status += 1;
                return { statuses: { a: { status: "healthy", checkStatuses: [{ status: "healthy" }] } } };
              },
              getBulkSystemHealthMatrix: async () => {
                calls.matrix += 1;
                return {
                  statuses: {
                    // Healthy overall, but failing in the staging slice.
                    a: { status: "healthy", checkStatuses: [], environments: { "env-prod": slice("healthy"), "env-stage": slice("unhealthy") } },
                    // No run in the environment: it has no slice.
                    b: { status: "healthy", checkStatuses: [], environments: { "env-stage": slice("healthy") } },
                  },
                };
              },
            }
          : {
              listSystems: async () => ({ systems: [{ id: "a", name: "A" }, { id: "b", name: "B" }] }),
              getIssues: async () => ({ groups: [], failedSources: [] }),
            },
    } as unknown as RpcClient;
    return { rpc, calls };
  }
  const ctx = (rpc: RpcClient, environmentId?: string) => ({
    context: {
      systemIds: ["a", "b"],
      rpcClient: rpc,
      userClient: rpc,
      systemNames: new Map(),
      locale: "en", environment: "production",
      ...(environmentId === undefined ? {} : { environmentId }),
    },
  });

  it("reads each system's status in the environment's own slice, not the cross-environment rollup", async () => {
    const { rpc, calls } = matrix();
    const dto = await widget("healthcheck.fleetHealth").resolve(ctx(rpc, "env-stage"));
    expect(dto).toEqual({ total: 2, counts: { up: 1, degraded: 0, down: 1, maintenance: 0, paused: 0, nodata: 0 } });
    expect(calls).toEqual({ status: 0, matrix: 1 });
  });

  it("a system with no slice in the environment reads as no data", async () => {
    const { rpc } = matrix();
    const dto = (await widget("healthcheck.systemsOverview").resolve(ctx(rpc, "env-prod"))) as {
      systems: Array<{ name: string; status: string }>;
    };
    expect(dto.systems.find((row) => row.name === "B")?.status).toBe("nodata");
    expect(dto.systems.find((row) => row.name === "A")?.status).toBe("up");
  });

  it("uses the plain rollup when the instance has no environment of that name", async () => {
    const { rpc, calls } = matrix();
    await widget("healthcheck.fleetHealth").resolve(ctx(rpc));
    expect(calls).toEqual({ status: 1, matrix: 0 });
  });
});

describe("healthcheck widgets read as the viewer, never with the service client", () => {
  function counting(handlers: Record<string, unknown>) {
    let calls = 0;
    const client = {
      forPlugin: (def: { pluginId?: string }) => {
        calls += 1;
        return def.pluginId === "healthcheck"
          ? handlers
          : { listSystems: async () => ({ systems: [{ id: "sys1", name: "Alpha" }] }) };
      },
    } as unknown as RpcClient;
    return { client, calls: () => calls };
  }
  const check = (name: string) => ({
    configurationId: `id-${name}`,
    configurationName: name,
    status: "healthy",
    lastRunAt: new Date("2026-12-12T05:50:00.000Z"),
  });

  it("healthcheck.checks lists the checks the viewer's read returns, not the team-private one the service client adds", async () => {
    const service = counting({
      getBulkSystemHealthStatus: async () => ({ statuses: { sys1: { status: "healthy", checkStatuses: [check("Mine"), check("PRIVATE")] } } }),
    });
    const viewer = counting({
      getBulkSystemHealthStatus: async () => ({ statuses: { sys1: { status: "healthy", checkStatuses: [check("Mine")] } } }),
    });
    const dto = await widget("healthcheck.checks").resolve({
      context: { systemIds: ["sys1"], rpcClient: service.client, userClient: viewer.client, systemNames: new Map(), locale: "en", environment: "production" },
    });
    expect(JSON.stringify(dto)).toContain("Mine");
    expect(JSON.stringify(dto)).not.toContain("PRIVATE");
    expect(service.calls()).toBe(0);
  });

  it("healthcheck.recentRuns reads the run history as the viewer", async () => {
    const service = counting({ getHistory: async () => ({ runs: [{ systemId: "sys1", status: "healthy", timestamp: new Date() }], total: 1 }) });
    const viewer = counting({ getHistory: async () => ({ runs: [], total: 0 }) });
    const dto = (await widget("healthcheck.recentRuns").resolve({
      context: { systemIds: ["sys1"], rpcClient: service.client, userClient: viewer.client, systemNames: new Map(), locale: "en", environment: "production" },
    })) as { runs: unknown[] };
    expect(dto.runs).toEqual([]);
    expect(service.calls()).toBe(0);
  });
});

describe("healthcheck.checkHistory", () => {
  const w = () => widget("healthcheck.checkHistory");
  const run = (configurationId: string, status: string, minutesAgo: number) => ({
    id: `${configurationId}-${minutesAgo}`,
    configurationId,
    systemId: "sys1",
    status,
    timestamp: new Date(Date.now() - minutesAgo * 60_000),
  });
  function fake({ runs, names }: { runs: ReturnType<typeof run>[]; names: Record<string, string> }) {
    const history: Array<Record<string, unknown>> = [];
    let statusCalls = 0;
    const client = {
      forPlugin: () => ({
        getBulkSystemHealthStatus: async () => {
          statusCalls += 1;
          return {
            statuses: {
              sys1: {
                status: "healthy",
                checkStatuses: Object.entries(names).map(([configurationId, configurationName]) => ({
                  configurationId,
                  configurationName,
                  status: "healthy",
                })),
              },
            },
          };
        },
        getHistory: async (input: Record<string, unknown>) => {
          history.push(input);
          return { runs, total: runs.length };
        },
      }),
    } as unknown as RpcClient;
    return { client, history, statusCalls: () => statusCalls };
  }
  const ctx = (client: RpcClient, systemIds: string[] = ["sys1"], rpcClient: RpcClient = client) => ({
    context: { systemIds, rpcClient, userClient: client, systemNames: new Map(), locale: "en", environment: "production" },
  });

  it("is an entity-section widget for components and systems", () => {
    expect(w()).toMatchObject({ surface: "entity-section", appliesTo: { entityKinds: ["component", "system"] } });
  });

  it("groups one history read per system by check, oldest first, with human results", async () => {
    const { client, history } = fake({
      names: { a: "API", b: "DB" },
      runs: [run("a", "unhealthy", 1), run("a", "healthy", 5), run("b", "degraded", 2), run("a", "healthy", 9)],
    });
    const dto = (await w().resolve(ctx(client))) as {
      checks: Array<{ check: string; runs: Array<{ result: string; at: string }> }>;
    };
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ systemId: "sys1", limit: 100, sortOrder: "desc" });
    const api = dto.checks.find((entry) => entry.check === "API");
    expect(api?.runs.map((r) => r.result)).toEqual(["Passed", "Passed", "Failed"]);
    const times = api?.runs.map((r) => new Date(r.at).getTime()) ?? [];
    expect(times).toEqual([...times].toSorted((x, y) => x - y));
    expect(dto.checks.find((entry) => entry.check === "DB")?.runs[0]?.result).toBe("Degraded");
    expect(JSON.stringify(dto)).not.toMatch(/"(healthy|unhealthy|degraded)"/);
    expect(w().dtoSchema.safeParse(dto).success).toBe(true);
  });

  it("makes no read without systems, and at most 5 reads however many systems link", async () => {
    const empty = fake({ names: {}, runs: [] });
    expect(await w().resolve(ctx(empty.client, []))).toEqual({ checks: [] });
    expect(empty.history).toHaveLength(0);
    const many = fake({ names: {}, runs: [] });
    await w().resolve(ctx(many.client, Array.from({ length: 12 }, (_, i) => `s${i}`)));
    expect(many.history).toHaveLength(5);
    expect(many.statusCalls()).toBe(1);
  });

  it("keeps at most 30 runs per check and 20 checks", async () => {
    const names = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`c${i}`, `Check ${i}`]));
    const runs = Array.from({ length: 25 }, (_, c) => Array.from({ length: 40 }, (_, r) => run(`c${c}`, "healthy", r + c))).flat();
    const { client } = fake({ names, runs });
    const dto = (await w().resolve(ctx(client))) as { checks: Array<{ runs: unknown[] }> };
    expect(dto.checks).toHaveLength(20);
    expect(dto.checks.every((entry) => entry.runs.length === 30)).toBe(true);
  });

  it("reads as the viewer: the runs of a team-private check the viewer may not read never appear", async () => {
    const service = fake({ names: { a: "Mine", p: "PRIVATE" }, runs: [run("a", "healthy", 1), run("p", "unhealthy", 1)] });
    const viewer = fake({ names: { a: "Mine" }, runs: [run("a", "healthy", 1)] });
    const dto = await w().resolve(ctx(viewer.client, ["sys1"], service.client));
    expect(JSON.stringify(dto)).toContain("Mine");
    expect(JSON.stringify(dto)).not.toContain("PRIVATE");
    expect(service.history).toHaveLength(0);
  });

  it("is denied, not empty, for a viewer the history read refuses", async () => {
    const denied = {
      forPlugin: () => ({
        getBulkSystemHealthStatus: async () => ({ statuses: {} }),
        getHistory: async () => {
          throw new Error("FORBIDDEN");
        },
      }),
    } as unknown as RpcClient;
    await expect(w().resolve(ctx(denied))).rejects.toThrow("FORBIDDEN");
  });
});
