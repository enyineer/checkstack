import { describe, test, expect } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import type {
  WidgetResolveContext,
  WidgetTypeDefinition,
} from "@checkstack/status-page-backend-api";
import { registerMaintenanceStatusWidgets } from "./status-page-widget";
import { stubRpcClient } from "@checkstack/test-utils-backend";

function capture(): WidgetTypeDefinition {
  let captured: WidgetTypeDefinition | undefined;
  registerMaintenanceStatusWidgets({
    register: (def) => {
      captured = def;
    },
  });
  if (!captured) throw new Error("no widget registered");
  return captured;
}

const noReadCtx: WidgetResolveContext = {
  rpcClient: stubRpcClient({
    forPlugin: () => {
      throw new Error("must not read");
    },
  }),
  cache: () => {
    throw new Error("must not read");
  },
  locale: "en",
  now: new Date(),
};

describe("maintenance widget — fail closed (S1)", () => {
  test("no bound systems resolves to empty without reading anything", async () => {
    const widget = capture();
    expect(
      await widget.resolvePublic({ config: {}, ctx: noReadCtx }),
    ).toEqual({ maintenances: [] });
  });
});

// ---------------------------------------------------------------------------
// Environment filtering: a page publishing a specific environment set omits
// systems (and maintenance windows whose only system is) outside those envs.
// ---------------------------------------------------------------------------

interface MaintenanceFixture {
  id: string;
  title: string;
  status: string;
  systemIds: string[];
  startAt: string;
  endAt: string;
  description?: string;
}

interface UpdateFixture {
  message: string;
  statusChange?: string;
  createdAt: string;
  /** "public" | "logged_in" | "internal" — only public reaches the page. */
  visibility: string;
  /** Internal author identity that must NEVER reach the public detail page. */
  createdBy?: string;
  createdByName?: string;
}

function makeCtx(args: {
  publishedEnvironmentIds?: string[];
  maintenances?: MaintenanceFixture[];
  /** maintenanceId -> its full internal update timeline (the bulk-fetch source). */
  updatesById?: Record<string, UpdateFixture[]>;
  envSystems?: Record<string, string[]>;
  systems?: Array<{ id: string; name: string }>;
  /** Team-private maintenance ids (auth `listPrivateObjectIds`). */
  privateIds?: string[];
  /** Called with the ids filter of every list read. */
  onList?: (ids: string[] | undefined) => void;
}): WidgetResolveContext {
  const {
    onList,
    publishedEnvironmentIds,
    maintenances = [],
    updatesById = {},
    envSystems = {},
    systems = [],
    privateIds = [],
  } = args;
  const memo = new Map<string, Promise<unknown>>();
  const api = {
    resolveEnvironments: async ({
      environmentIds,
    }: {
      environmentIds: string[];
    }) =>
      environmentIds.map((id) => ({
        id,
        name: id,
        description: null,
        systemIds: envSystems[id] ?? [],
        metadata: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    listGroups: async () => [],
    listPrivateObjectIds: async () => privateIds,
    listSystems: async () => ({ systems }),
    listMaintenances: async ({
      ids,
      limit = 20,
      offset = 0,
    }: { ids?: string[]; limit?: number; offset?: number } = {}) => {
      onList?.(ids);
      const matching = ids ? maintenances.filter(({ id }) => ids.includes(id)) : maintenances;
      return {
        items: matching.slice(offset, offset + limit),
        total: matching.length,
        limit,
        offset,
      };
    },
    getBulkMaintenanceUpdates: async ({
      maintenanceIds,
    }: {
      maintenanceIds: string[];
    }) => {
      const updates: Record<string, UpdateFixture[]> = {};
      for (const id of maintenanceIds) updates[id] = updatesById[id] ?? [];
      return { updates };
    },
  };
  return {
    rpcClient: stubRpcClient({
      forPlugin: () => api,
    }),
    cache: <T,>({
      key,
      loader,
    }: {
      key: string;
      loader: () => Promise<T>;
    }): Promise<T> => {
      const existing = memo.get(key);
      if (existing) return existing as Promise<T>;
      const created = loader();
      memo.set(key, created);
      return created;
    },
    locale: "en",
    now: new Date(),
    publishedEnvironmentIds,
  };
}

describe("maintenance widget — environment filtering", () => {
  const envSystems = { prod: ["prod-sys"], stage: ["stage-sys"] };
  const systems = [
    { id: "prod-sys", name: "Prod System" },
    { id: "stage-sys", name: "Stage System" },
  ];

  test("resolveScopedSystems keeps only systems in the published env", async () => {
    const widget = capture();
    const scope = await widget.resolveScopedSystems!({
      config: { systemIds: ["prod-sys", "stage-sys"] },
      ctx: makeCtx({ publishedEnvironmentIds: ["prod"], envSystems, systems }),
    });
    expect([...scope].toSorted()).toEqual(["prod-sys"]);
  });

  test("resolvePublic drops a staging-only window when publishing prod", async () => {
    const maintenances: MaintenanceFixture[] = [
      {
        id: "stage-only",
        title: "Stage maintenance",
        status: "scheduled",
        systemIds: ["stage-sys"],
        startAt: "2026-07-10T00:00:00Z",
        endAt: "2026-07-10T01:00:00Z",
      },
      {
        id: "prod-window",
        title: "Prod maintenance",
        status: "scheduled",
        systemIds: ["prod-sys"],
        startAt: "2026-07-10T00:00:00Z",
        endAt: "2026-07-10T01:00:00Z",
      },
    ];
    const widget = capture();
    const result = (await widget.resolvePublic({
      config: { systemIds: ["prod-sys", "stage-sys"], showUpdates: false },
      ctx: makeCtx({
        publishedEnvironmentIds: ["prod"],
        maintenances,
        envSystems,
        systems,
      }),
    })) as { maintenances: Array<{ id: string; systems: string[] }> };
    expect(result.maintenances.map((m) => m.id)).toEqual(["prod-window"]);
  });
});

// ---------------------------------------------------------------------------
// resolveDetail — the individual maintenance page. Returns ALL public updates
// (never capped by `maxUpdates`) and the maintenance's description (Items 5/6),
// keeping the same scope gate + createdBy strip as resolvePublic.
// ---------------------------------------------------------------------------

describe("maintenance widget — resolveDetail (full detail page)", () => {
  const systems = [{ id: "s1", name: "System One" }];
  const window: MaintenanceFixture = {
    id: "mw-1",
    title: "DB upgrade",
    status: "in_progress",
    systemIds: ["s1"],
    startAt: "2026-07-10T00:00:00Z",
    endAt: "2026-07-10T02:00:00Z",
    description: "We are upgrading Postgres. See **details**.",
  };
  const updatesById = {
    "mw-1": [
      { message: "m1 public", statusChange: "scheduled", createdAt: "2026-07-10T00:00:00Z", visibility: "public", createdBy: "op-9", createdByName: "Bob" },
      { message: "m2 internal", createdAt: "2026-07-10T00:15:00Z", visibility: "internal" },
      { message: "m3 public", statusChange: "in_progress", createdAt: "2026-07-10T00:30:00Z", visibility: "public" },
      { message: "m4 public", createdAt: "2026-07-10T01:00:00Z", visibility: "public" },
    ],
  };

  test("returns ALL public updates (ignoring maxUpdates) + description", async () => {
    const widget = capture();
    const detail = (await widget.resolveDetail!({
      id: "mw-1",
      config: { systemIds: ["s1"], maxUpdates: 1 },
      ctx: makeCtx({ maintenances: [window], updatesById, systems }),
    })) as {
      description?: string;
      updates: Array<{ message: string }>;
    } | null;
    if (!detail) throw new Error("expected detail");
    expect(detail.updates.map((u) => u.message)).toEqual([
      "m4 public",
      "m3 public",
      "m1 public",
    ]);
    expect(JSON.stringify(detail.updates)).not.toContain("Bob");
    expect(detail.description).toBe("We are upgrading Postgres. See **details**.");
  });

  test("a team-private maintenance never reaches the public page (list or detail)", async () => {
    const widget = capture();
    const ctx = () =>
      makeCtx({
        maintenances: [window, { ...window, id: "mw-2", title: "Public one" }],
        updatesById,
        systems,
        privateIds: ["mw-1"],
      });
    const list = (await widget.resolvePublic({
      config: { systemIds: ["s1"] },
      ctx: ctx(),
    })) as { maintenances: Array<{ id: string }> };
    expect(list.maintenances.map((m) => m.id)).toEqual(["mw-2"]);
    expect(
      await widget.resolveDetail!({
        id: "mw-1",
        config: { systemIds: ["s1"] },
        ctx: ctx(),
      }),
    ).toBeNull();
  });

  test("many mentioned ids are read in one list by id, with the gate of the detail page", async () => {
    const lists: Array<string[] | undefined> = [];
    const ids = ["mw-1", "private", "elsewhere", "made-up"];
    const surfaced = await capture().resolveSurfacedIds!({
      ids,
      config: { systemIds: ["s1"] },
      ctx: makeCtx({
        maintenances: [
          window,
          { ...window, id: "private" },
          { ...window, id: "elsewhere", systemIds: ["s2"] },
          { ...window, id: "not-asked" },
        ],
        systems,
        privateIds: ["private"],
        onList: (asked) => lists.push(asked),
      }),
    });
    expect(surfaced).toEqual(["mw-1"]);
    expect(lists).toEqual([ids]);
  });

  test("returns null for an id the page does not surface (anti-enumeration gate)", async () => {
    const widget = capture();
    expect(
      await widget.resolveDetail!({
        id: "other-window",
        config: { systemIds: ["s1"] },
        ctx: makeCtx({ maintenances: [window], updatesById, systems }),
      }),
    ).toBeNull();
  });

  test("returns null when nothing is bound (fail closed, no read)", async () => {
    const widget = capture();
    expect(
      await widget.resolveDetail!({ id: "mw-1", config: {}, ctx: noReadCtx }),
    ).toBeNull();
  });
});

// See the incidents widget: the renderer and detail page ship in the plugin's
// lean public remote, which the custom-domain bundle loads on demand.
describe("maintenance widget - public renderer remote", () => {
  test("declares its frontend renderer remote for the custom-domain bundle", () => {
    expect(capture().rendererRemote).toBe("@checkstack/maintenance-frontend");
  });
});

describe("maintenance widget - public system name fallback", () => {
  const systems = [{ id: "s1", name: "Checkout" }];

  const names = async ({
    systemLabels,
    publicSystemLabels,
    systemId = "s1",
  }: {
    systemLabels?: Record<string, string>;
    publicSystemLabels?: Record<string, string>;
    systemId?: string;
  }) => {
    const ctx = { ...makeCtx({ systems }), ...(publicSystemLabels ? { publicSystemLabels } : {}) };
    const detailed = await capture().resolveScopedSystemsDetailed!({
      config: { systemIds: [systemId], ...(systemLabels ? { systemLabels } : {}) },
      ctx,
    });
    return detailed.map((d) => d.name);
  };

  test("the block's own label wins over the page-wide label and the catalog name", async () => {
    expect(
      await names({
        systemLabels: { s1: "Block label" },
        publicSystemLabels: { s1: "Page label" },
      }),
    ).toEqual(["Block label"]);
  });

  test("the page-wide public label wins over the catalog name", async () => {
    expect(await names({ publicSystemLabels: { s1: "Page label" } })).toEqual([
      "Page label",
    ]);
  });

  test("the block's labels are the page's names for the other blocks", () => {
    expect(
      capture().publicSystemLabels?.({
        config: { systemIds: ["s1"], systemLabels: { s1: "Block label" } },
      }),
    ).toEqual({ s1: "Block label" });
  });

  test("with no label the catalog display name is shown", async () => {
    expect(await names({})).toEqual(["Checkout"]);
  });

  test("a system without a name is left out, its id is never shown", async () => {
    expect(await names({ systemId: "gone-id" })).toEqual([]);
  });
});
