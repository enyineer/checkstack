import { Versioned } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import type { AuthUser } from "@checkstack/backend-api";
import {
  DASHBOARD_WIDGET_PANEL_TYPE,
  type Dashboard,
  type DashboardDataSourceSpec,
  type DashboardWallPayload,
  type Panel,
} from "@checkstack/dashboards-common";
import { catalogAccess, filterCatalogIdsForCaller } from "@checkstack/catalog-common";
import {
  createInheritanceWorld,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import type { TriageCreatorIssueReader } from "@checkstack/triage-common";
import type {
  TriageWallCreator,
} from "@checkstack/triage-backend-api";
import {
  createDashboardWallView,
  type DashboardWallViewDeps,
} from "./wall-view";
import type {
  DashboardSnapshotReader,
  DashboardWidgetSnapshotReader,
} from "@checkstack/dashboards-backend-api";

const NOW = new Date("2026-01-01T12:00:00.000Z");

const creator: TriageWallCreator = {
  id: "creator",
  name: "Creator",
  roles: ["viewer"],
  accessRules: ["rule.read"],
  teamIds: ["team-a"],
};

function panel({
  id,
  type = "dashboards.timeseries",
  queries = [],
  y = 0,
}: {
  id: string;
  type?: string;
  queries?: Panel["queries"];
  y?: number;
}): Panel {
  return {
    id,
    type,
    title: id,
    gridPos: { x: 0, y, w: 6, h: 3 },
    queries,
    options: {},
  };
}

function dashboard(panels: Panel[], overrides: Partial<Dashboard> = {}): Dashboard {
  return {
    id: "dash",
    systemId: null,
    title: "Ops",
    description: null,
    tags: [],
    visibility: "team",
    visibleRoleIds: [],
    createdBy: "creator",
    createdAt: NOW,
    updatedAt: NOW,
    panels,
    settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 0 },
    ...overrides,
  };
}

const query = (refId: string, dataSourceId = "src.ok", systemId = "sys-1") => ({
  refId,
  dataSourceId,
  query: { n: 1 },
  hidden: false,
  systemId,
});

const spec = {
  query: new Versioned({ version: 1, schema: z.object({ n: z.number() }) }),
} as unknown as DashboardDataSourceSpec;

interface Harness {
  deps: DashboardWallViewDeps;
  reads: Array<{ systemId: string }>;
  errors: unknown[];
  state: {
    dashboard: Dashboard | undefined;
    canView: boolean;
    /** The access lookup fails (auth unreachable) instead of answering. */
    accessLookupFails: boolean;
    readable: Set<string>;
    cache: Map<string, unknown>;
    reader: DashboardSnapshotReader["read"];
    widgetReader: DashboardWidgetSnapshotReader["read"];
    viewers: AuthUser[];
  };
}

function harness(initial: Partial<Harness["state"]> = {}): Harness {
  const reads: Harness["reads"] = [];
  const errors: unknown[] = [];
  const state: Harness["state"] = {
    dashboard: dashboard([panel({ id: "p1", queries: [query("A")] })]),
    canView: true,
    accessLookupFails: false,
    readable: new Set(["sys-1"]),
    cache: new Map(),
    reader: async ({ systemId }) => {
      reads.push({ systemId });
      return {
        status: "ok",
        frames: [
          { kind: "timeseries", series: [{ id: "a", name: "a", points: [{ t: 1, v: 1 }] }] },
        ],
      };
    },
    widgetReader: async () => ({
      status: "ok",
      visualization: "dashboards.status",
      title: "Widget",
      frames: [],
    }),
    viewers: [],
    ...initial,
  };
  const deps: DashboardWallViewDeps = {
    getDashboard: async () => state.dashboard,
    canViewDashboard: async ({ principal }) => {
      state.viewers.push(principal);
      if (state.accessLookupFails) throw new Error("auth unreachable");
      return state.canView;
    },
    readableSystemIds: async ({ ids }) =>
      new Set(ids.filter((id) => state.readable.has(id))),
    dataSourceSpec: (id) => (id.startsWith("src.") ? spec : undefined),
    snapshotReader: (id) =>
      id === "src.ok" || id === "src.restricted"
        ? { dataSourceId: id, read: (args) => state.reader(args) }
        : undefined,
    widgetSnapshotReader: (id) =>
      id === "w.ok" || id === "w.restricted"
        ? { widgetId: id, read: (args) => state.widgetReader(args) }
        : undefined,
    widgetUnsupportedMessage: (id) =>
      id === "w.noted" ? "Not available: because of a reason." : undefined,
    gate: async ({ ids }) => [...ids],
    cache: {
      read: async ({ key, load }) => {
        if (state.cache.has(key)) return state.cache.get(key) as never;
        const value = await load();
        state.cache.set(key, value);
        return value;
      },
    },
    rpcClient: {} as DashboardWallViewDeps["rpcClient"],
    onReaderError: ({ error }) => errors.push(error),
  };
  return { deps, reads, errors, state };
}

const scope = { kind: "dashboard" as const, dashboardId: "dash" };

const noIssues: TriageCreatorIssueReader = async () => [];

async function readPayload(
  h: Harness,
  who: TriageWallCreator = creator,
  readIssues: TriageCreatorIssueReader = noIssues,
): Promise<DashboardWallPayload> {
  const view = createDashboardWallView(h.deps);
  const result = await view.read({
    scope,
    creator: who,
    linkName: "TV",
    now: NOW,
    readIssues,
  });
  if (result.state !== "ok") throw new Error(`expected ok, got ${result.state}`);
  return result.payload as unknown as DashboardWallPayload;
}

describe("authorizeCreate (per principal)", () => {
  const principal: AuthUser = {
    type: "user",
    id: "u",
    roles: [],
    accessRules: [],
    teamIds: [],
  } as unknown as AuthUser;

  it("allows a principal who can view the dashboard", async () => {
    const h = harness();
    const result = await createDashboardWallView(h.deps).authorizeCreate({ principal, scope, environmentId: null });
    expect(result).toEqual({ ok: true });
  });

  it("denies a principal who cannot view the dashboard", async () => {
    const h = harness({ canView: false });
    const result = await createDashboardWallView(h.deps).authorizeCreate({ principal, scope, environmentId: null });
    expect(result.ok).toBe(false);
  });

  it("denies a dashboard that does not exist, same as one that is hidden", async () => {
    const h = harness({ dashboard: undefined });
    const result = await createDashboardWallView(h.deps).authorizeCreate({ principal, scope, environmentId: null });
    expect(result.ok).toBe(false);
  });

  it("denies a non-dashboard scope", async () => {
    const h = harness();
    const result = await createDashboardWallView(h.deps).authorizeCreate({
      principal,
      scope: { kind: "systems", systemIds: ["s"] },
      environmentId: null,
    });
    expect(result.ok).toBe(false);
  });

  it("denies a dashboard link that names an environment (its own queries pick theirs)", async () => {
    const h = harness();
    const result = await createDashboardWallView(h.deps).authorizeCreate({
      principal,
      scope,
      environmentId: "prod",
    });
    expect(result.ok).toBe(false);
  });
});

describe("read as the creator", () => {
  it("serves layout without queries plus one snapshot per panel", async () => {
    const payload = await readPayload(harness());
    expect(payload.dashboard.panels[0]?.queries).toEqual([]);
    expect(JSON.stringify(payload)).not.toContain("sys-1");
    expect(payload.snapshots).toHaveLength(1);
    expect(payload.snapshots[0]?.queries[0]?.state.status).toBe("ok");
  });

  it("reads with the creator's own principal, never an anonymous one", async () => {
    const h = harness();
    await readPayload(h);
    expect(h.state.viewers[0]).toMatchObject({
      id: "creator",
      teamIds: ["team-a"],
      accessRules: ["rule.read"],
    });
  });

  it("revokes the link when the dashboard is deleted", async () => {
    const h = harness({ dashboard: undefined });
    const result = await createDashboardWallView(h.deps).read({
      scope,
      creator,
      linkName: "TV",
      now: NOW,
      readIssues: noIssues,
    });
    expect(result).toEqual({ state: "unavailable", revoke: true });
  });

  it("revokes when the creator lost access", async () => {
    const h = harness({ canView: false });
    const result = await createDashboardWallView(h.deps).read({
      scope,
      creator,
      linkName: "TV",
      now: NOW,
      readIssues: noIssues,
    });
    expect(result).toEqual({ state: "unavailable", revoke: true });
    expect(h.reads).toHaveLength(0);
  });

  it("throws instead of revoking when the access lookup itself fails", async () => {
    // Triage answers `unavailable` to a throw and keeps the link.
    const h = harness({ accessLookupFails: true });
    await expect(
      createDashboardWallView(h.deps).read({
        scope,
        creator,
        linkName: "TV",
        now: NOW,
        readIssues: noIssues,
      }),
    ).rejects.toThrow("auth unreachable");
  });

  it("hands the reader the issue reader bound to the creator, not a service read", async () => {
    const asked: string[][] = [];
    const creatorReader: TriageCreatorIssueReader = async ({ systemIds }) => {
      asked.push([...systemIds]);
      return [];
    };
    const h = harness();
    let received: unknown;
    h.state.reader = async (args) => {
      received = args.readIssues;
      await args.readIssues({ systemIds: ["sys-1"] });
      return { status: "ok", frames: [] };
    };
    await readPayload(h, creator, creatorReader);
    expect(received).toBe(creatorReader);
    expect(asked).toEqual([["sys-1"]]);
  });

  it("marks a query on a system the creator can no longer read as restricted, without reading it", async () => {
    const h = harness({ readable: new Set() });
    const payload = await readPayload(h);
    expect(payload.snapshots[0]?.queries[0]?.state.status).toBe("restricted");
    expect(h.reads).toHaveLength(0);
  });

  it("narrows per query: one system readable, another not", async () => {
    const h = harness({
      dashboard: dashboard([
        panel({
          id: "p1",
          queries: [query("A", "src.ok", "sys-1"), query("B", "src.ok", "sys-2")],
        }),
      ]),
    });
    const payload = await readPayload(h);
    const states = payload.snapshots[0]?.queries.map((q) => q.state.status);
    expect(states).toEqual(["ok", "restricted"]);
  });

  it("restricts a team-private system although the creator holds the global rule", async () => {
    const h = harness({
      dashboard: dashboard([
        panel({
          id: "p1",
          queries: [
            query("A", "src.ok", "open"),
            query("B", "src.ok", "private"),
          ],
        }),
      ]),
    });
    const access = createInheritanceWorld({
      childType: "dashboards.dashboard",
      kind: "operational",
    });
    access.setTeams({ userId: creator.id, teamIds: [] });
    access.setSystemTuples({
      systemId: "private",
      tuples: [PRIVATE_MARKER, teamRole({ teamId: "red", role: "viewer" })],
    });
    // The same system filter as the plugin's own wiring.
    h.deps.readableSystemIds = ({ principal, ids }) =>
      filterCatalogIdsForCaller({
        user: principal,
        auth: access.auth,
        kind: "system",
        ids,
      });
    const payload = await readPayload(h, {
      ...creator,
      accessRules: [catalogAccess.system.read.qualifiedId],
      teamIds: [],
    });
    const states = payload.snapshots[0]?.queries.map((q) => q.state.status);
    expect(states).toEqual(["ok", "restricted"]);
    expect(h.reads).toEqual([{ systemId: "open" }]);
  });

  it("shows a data source without a reader as unsupported", async () => {
    const h = harness({
      dashboard: dashboard([panel({ id: "p1", queries: [query("A", "src.none")] })]),
    });
    const payload = await readPayload(h);
    expect(payload.snapshots[0]?.queries[0]?.state.status).toBe("unsupported");
  });

  function widgetPanel(id: string, widgetId: string): Panel {
    return {
      ...panel({ id, type: DASHBOARD_WIDGET_PANEL_TYPE }),
      options: { widgetId },
    };
  }

  it("shows a widget without a reader as a not-available tile", async () => {
    const h = harness({
      dashboard: dashboard([widgetPanel("w", "w.none")]),
    });
    const payload = await readPayload(h);
    expect(payload.snapshots[0]?.widget?.status).toBe("unsupported");
  });

  it("explains why a widget has no wall form", async () => {
    const h = harness({
      dashboard: dashboard([widgetPanel("w", "w.noted")]),
    });
    const payload = await readPayload(h);
    expect(payload.snapshots[0]?.widget).toEqual({
      status: "unsupported",
      message: "Not available: because of a reason.",
    });
  });

  it("serves a widget with a reader as frames, resolved as the creator", async () => {
    const h = harness({
      dashboard: dashboard([widgetPanel("w", "w.ok")]),
    });
    let received: string[] = [];
    h.state.widgetReader = async ({ readableSystemIds }) => {
      received = await readableSystemIds(["sys-1", "sys-2"]);
      return {
        status: "ok",
        visualization: "dashboards.status",
        title: "Health",
        frames: [],
      };
    };
    const payload = await readPayload(h);
    expect(payload.snapshots[0]?.widget).toMatchObject({
      status: "ok",
      visualization: "dashboards.status",
      title: "Health",
    });
    // Narrowed to what the creator may read (`sys-1` only).
    expect(received).toEqual(["sys-1"]);
  });

  it("marks a widget the creator cannot read as restricted and never caches it", async () => {
    const h = harness({
      dashboard: dashboard([widgetPanel("w", "w.restricted")]),
    });
    h.state.widgetReader = async () => ({ status: "restricted" });
    const payload = await readPayload(h);
    expect(payload.snapshots[0]?.widget?.status).toBe("restricted");
    expect(h.state.cache.size).toBe(0);
  });

  it("shows a failing widget reader as an error without leaking its message", async () => {
    const h = harness({
      dashboard: dashboard([widgetPanel("w", "w.ok")]),
    });
    h.state.widgetReader = async () => {
      throw new Error("db password=hunter2 refused");
    };
    const payload = await readPayload(h);
    expect(JSON.stringify(payload)).not.toContain("hunter2");
    expect(payload.snapshots[0]?.widget?.status).toBe("error");
  });

  it("reports an invalid stored query as an error", async () => {
    const h = harness({
      dashboard: dashboard([
        panel({
          id: "p1",
          queries: [{ ...query("A"), query: { n: "not a number" } }],
        }),
      ]),
    });
    const payload = await readPayload(h);
    expect(payload.snapshots[0]?.queries[0]?.state.status).toBe("error");
  });

  it("shows a failing reader as an error without leaking its message", async () => {
    const h = harness();
    h.state.reader = async () => {
      throw new Error("db password=hunter2 refused");
    };
    const payload = await readPayload(h);
    const state = payload.snapshots[0]?.queries[0]?.state;
    expect(state?.status).toBe("error");
    expect(JSON.stringify(payload)).not.toContain("hunter2");
    expect(h.errors).toHaveLength(1);
  });

  it("does not run hidden queries", async () => {
    const h = harness({
      dashboard: dashboard([
        panel({ id: "p1", queries: [{ ...query("A"), hidden: true }] }),
      ]),
    });
    const payload = await readPayload(h);
    expect(payload.snapshots[0]?.queries).toEqual([]);
    expect(h.reads).toHaveLength(0);
  });

  it("treats a reader's restricted answer as restricted and does not cache it", async () => {
    const h = harness();
    h.state.reader = async () => ({ status: "restricted" });
    const payload = await readPayload(h);
    expect(payload.snapshots[0]?.queries[0]?.state.status).toBe("restricted");
    expect(h.state.cache.size).toBe(0);
  });

  it("does not cache a failure", async () => {
    const h = harness();
    h.state.reader = async () => {
      throw new Error("boom");
    };
    await readPayload(h);
    expect(h.state.cache.size).toBe(0);
  });
});

describe("shared cache never crosses principals", () => {
  it("reads again for another creator and when the same creator's rules changed", async () => {
    const h = harness();
    await readPayload(h);
    await readPayload(h);
    expect(h.reads).toHaveLength(1);

    await readPayload(h, { ...creator, id: "other" });
    expect(h.reads).toHaveLength(2);

    await readPayload(h, { ...creator, accessRules: ["rule.read", "rule.more"] });
    expect(h.reads).toHaveLength(3);

    await readPayload(h, { ...creator, teamIds: [] });
    expect(h.reads).toHaveLength(4);
  });
});

describe("series names on the wall", () => {
  it("applies each query's own name, also when the read is shared", async () => {
    const h = harness({
      dashboard: dashboard([
        panel({ id: "p1", queries: [{ ...query("A"), legend: "Checkout" }] }),
        panel({ id: "p2", queries: [{ ...query("A"), legend: "Cart" }] }),
      ]),
    });
    const view = createDashboardWallView(h.deps);
    const result = await view.read({
      scope: { dashboardId: "dash" },
      creator,
      now: NOW,
      readIssues: noIssues,
    });
    if (result.state !== "ok") throw new Error("unavailable");
    const json = JSON.stringify(result.payload);
    expect(json).toContain('"name":"Checkout"');
    expect(json).toContain('"name":"Cart"');
  });
});
