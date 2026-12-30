import { describe, test, expect } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import type {
  WidgetResolveContext,
  WidgetTypeDefinition,
} from "@checkstack/status-page-backend-api";
import { registerIncidentStatusWidgets } from "./status-page-widget";
import { stubRpcClient } from "@checkstack/test-utils-backend";

/** Capture the single widget the plugin registers, to exercise it directly. */
function capture(): WidgetTypeDefinition {
  let captured: WidgetTypeDefinition | undefined;
  registerIncidentStatusWidgets({
    register: (def) => {
      captured = def;
    },
  });
  if (!captured) throw new Error("no widget registered");
  return captured;
}

/** A context that throws on ANY read — proves the resolver touched no data. */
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

describe("incidents widget — fail closed (S1)", () => {
  test("no bound systems resolves to empty without reading anything", async () => {
    const widget = capture();
    expect(
      await widget.resolvePublic({ config: {}, ctx: noReadCtx }),
    ).toEqual({ incidents: [] });
  });

  test("binds exactly the configured systems (publish-gate input)", () => {
    expect(
      capture().boundResources({ systemIds: ["s1", "s2"], limit: 5 }),
    ).toEqual([
      { resourceType: "catalog.system", resourceId: "s1" },
      { resourceType: "catalog.system", resourceId: "s2" },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Environment filtering: when a page publishes a specific environment set, the
// widget omits systems (and thus incidents whose only affected system is)
// outside those environments - across resolvePublic AND resolveScopedSystems.
// ---------------------------------------------------------------------------

interface IncidentFixture {
  id: string;
  title: string;
  status: string;
  severity: string;
  systemIds: string[];
  createdAt: string;
  updatedAt: string;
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
  incidents?: IncidentFixture[];
  /** incidentId -> its full internal update timeline (the bulk-fetch source). */
  updatesById?: Record<string, UpdateFixture[]>;
  /** environmentId -> member system ids (the catalog env->systems mapping). */
  envSystems?: Record<string, string[]>;
  systems?: Array<{ id: string; name: string }>;
  /** Team-private incident ids (auth `listPrivateObjectIds`). */
  privateIds?: string[];
  /** Called with the ids filter of every list read. */
  onList?: (ids: string[] | undefined) => void;
}): WidgetResolveContext {
  const {
    onList,
    publishedEnvironmentIds,
    incidents = [],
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
    listIncidents: async ({
      ids,
      limit = 20,
      offset = 0,
    }: { ids?: string[]; limit?: number; offset?: number } = {}) => {
      onList?.(ids);
      const matching = ids ? incidents.filter(({ id }) => ids.includes(id)) : incidents;
      return {
        items: matching.slice(offset, offset + limit),
        total: matching.length,
        limit,
        offset,
      };
    },
    getBulkIncidentUpdates: async ({
      incidentIds,
    }: {
      incidentIds: string[];
    }) => {
      const updates: Record<string, UpdateFixture[]> = {};
      for (const id of incidentIds) updates[id] = updatesById[id] ?? [];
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

describe("incidents widget — environment filtering", () => {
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

  test("no env filter keeps every bound system", async () => {
    const widget = capture();
    const scope = await widget.resolveScopedSystems!({
      config: { systemIds: ["prod-sys", "stage-sys"] },
      ctx: makeCtx({ envSystems, systems }),
    });
    expect([...scope].toSorted()).toEqual(["prod-sys", "stage-sys"]);
  });

  test("resolvePublic drops a staging-only incident when publishing prod", async () => {
    const incidents: IncidentFixture[] = [
      {
        id: "stage-only",
        title: "Stage outage",
        status: "investigating",
        severity: "minor",
        systemIds: ["stage-sys"],
        createdAt: "2026-07-01T00:00:00Z",
        updatedAt: "2026-07-01T00:00:00Z",
      },
      {
        id: "prod-inc",
        title: "Prod outage",
        status: "investigating",
        severity: "major",
        systemIds: ["prod-sys"],
        createdAt: "2026-07-01T00:00:00Z",
        updatedAt: "2026-07-01T00:00:00Z",
      },
    ];
    const widget = capture();
    const result = (await widget.resolvePublic({
      config: { systemIds: ["prod-sys", "stage-sys"], showUpdates: false },
      ctx: makeCtx({
        publishedEnvironmentIds: ["prod"],
        incidents,
        envSystems,
        systems,
      }),
    })) as { incidents: Array<{ id: string; systems: string[] }> };
    expect(result.incidents.map((i) => i.id)).toEqual(["prod-inc"]);
  });

  test("resolvePublic labels a minor incident as Informational and keeps severity minor", async () => {
    const incidents: IncidentFixture[] = [
      {
        id: "stage-only",
        title: "Stage outage",
        status: "investigating",
        severity: "minor",
        systemIds: ["prod-sys"],
        createdAt: "2026-07-01T00:00:00Z",
        updatedAt: "2026-07-01T00:00:00Z",
      },
    ];
    const widget = capture();
    const result = (await widget.resolvePublic({
      config: { systemIds: ["prod-sys"], showUpdates: false },
      ctx: makeCtx({
        publishedEnvironmentIds: ["prod"],
        incidents,
        envSystems,
        systems,
      }),
    })) as { incidents: Array<{ severity: string; severityLabel?: string }> };
    expect(result.incidents[0]?.severity).toBe("minor");
    expect(result.incidents[0]?.severityLabel).toBe("Informational");
  });

  test("an open incident carries the status the app gives its systems", async () => {
    const at = "2026-07-01T00:00:00Z";
    const incidents: IncidentFixture[] = [
      { id: "major", title: "a", status: "investigating", severity: "major", systemIds: ["prod-sys"], createdAt: at, updatedAt: at },
      { id: "critical", title: "b", status: "identified", severity: "critical", systemIds: ["prod-sys"], createdAt: at, updatedAt: at },
      { id: "minor", title: "c", status: "investigating", severity: "minor", systemIds: ["prod-sys"], createdAt: at, updatedAt: at },
    ];
    const widget = capture();
    const result = (await widget.resolvePublic({
      config: { systemIds: ["prod-sys"], showUpdates: false },
      ctx: makeCtx({ incidents, envSystems, systems }),
    })) as { incidents: Array<{ id: string; impact?: string }> };
    expect(
      Object.fromEntries(result.incidents.map((i) => [i.id, i.impact])),
    ).toEqual({ major: "degraded", critical: "major_outage", minor: undefined });
  });

  test("multi-env incident is kept but labels only its published-env systems", async () => {
    const incidents: IncidentFixture[] = [
      {
        id: "both",
        title: "Cross-env outage",
        status: "investigating",
        severity: "major",
        systemIds: ["prod-sys", "stage-sys"],
        createdAt: "2026-07-01T00:00:00Z",
        updatedAt: "2026-07-01T00:00:00Z",
      },
    ];
    const widget = capture();
    const result = (await widget.resolvePublic({
      config: { systemIds: ["prod-sys", "stage-sys"], showUpdates: false },
      ctx: makeCtx({
        publishedEnvironmentIds: ["prod"],
        incidents,
        envSystems,
        systems,
      }),
    })) as { incidents: Array<{ id: string; systems: string[] }> };
    expect(result.incidents).toHaveLength(1);
    // Only the published-env (prod) system is labeled; the staging system is
    // not leaked even though the incident also affects it (multi-env caveat).
    expect(result.incidents[0]?.systems).toEqual(["Prod System"]);
  });
});

// ---------------------------------------------------------------------------
// resolveDetail — the individual incident page. Unlike the summary block, it
// returns ALL public updates (never capped by `maxUpdates`) and the incident's
// description (Items 4/5/6), while keeping the same scope gate + createdBy strip.
// ---------------------------------------------------------------------------

describe("incidents widget — resolveDetail (full detail page)", () => {
  const systems = [{ id: "s1", name: "System One" }];
  const incident: IncidentFixture = {
    id: "inc-1",
    title: "API outage",
    status: "monitoring",
    severity: "major",
    systemIds: ["s1"],
    createdAt: "2026-07-01T00:00:00Z",
    updatedAt: "2026-07-02T00:00:00Z",
    description: "Full **markdown** postmortem body.",
  };
  // Five public updates + one internal one. The block caps to maxUpdates (1);
  // the detail page must return every PUBLIC update and drop the internal one.
  const updatesById = {
    "inc-1": [
      { message: "u1 public", statusChange: "investigating", createdAt: "2026-07-01T01:00:00Z", visibility: "public", createdBy: "op-1", createdByName: "Alice" },
      { message: "u2 public", statusChange: "identified", createdAt: "2026-07-01T02:00:00Z", visibility: "public" },
      { message: "u3 internal only", createdAt: "2026-07-01T02:30:00Z", visibility: "internal" },
      { message: "u4 public", statusChange: "fixing", createdAt: "2026-07-01T03:00:00Z", visibility: "public" },
      { message: "u5 public", createdAt: "2026-07-01T04:00:00Z", visibility: "public" },
      { message: "u6 public", statusChange: "monitoring", createdAt: "2026-07-01T05:00:00Z", visibility: "public" },
    ],
  };

  test("a team-private incident never reaches the public page (list or detail)", async () => {
    const widget = capture();
    const ctx = () =>
      makeCtx({
        incidents: [incident, { ...incident, id: "inc-2", title: "Public one" }],
        updatesById,
        systems,
        privateIds: ["inc-1"],
      });
    const list = (await widget.resolvePublic({
      config: { systemIds: ["s1"], showUpdates: false },
      ctx: ctx(),
    })) as { incidents: Array<{ id: string }> };
    expect(list.incidents.map((i) => i.id)).toEqual(["inc-2"]);
    expect(
      await widget.resolveDetail!({
        id: "inc-1",
        config: { systemIds: ["s1"] },
        ctx: ctx(),
      }),
    ).toBeNull();
  });

  test("many mentioned ids are read in one list by id, with the gate of the detail page", async () => {
    const lists: Array<string[] | undefined> = [];
    const ids = ["inc-1", "private", "elsewhere", "made-up"];
    const surfaced = await capture().resolveSurfacedIds!({
      ids,
      config: { systemIds: ["s1"] },
      ctx: makeCtx({
        incidents: [
          incident,
          { ...incident, id: "private" },
          { ...incident, id: "elsewhere", systemIds: ["s2"] },
          { ...incident, id: "not-asked" },
        ],
        systems,
        privateIds: ["private"],
        onList: (asked) => lists.push(asked),
      }),
    });
    expect(surfaced).toEqual(["inc-1"]);
    expect(lists).toEqual([ids]);
  });

  test("finds an incident that sits beyond the first list page (no silent truncation)", async () => {
    const filler: IncidentFixture[] = Array.from({ length: 130 }, (_, i) => ({
      ...incident,
      id: `filler-${i}`,
      title: `Filler ${i}`,
    }));
    const widget = capture();
    const detail = (await widget.resolveDetail!({
      id: "inc-1",
      config: { systemIds: ["s1"], maxUpdates: 1 },
      ctx: makeCtx({
        incidents: [...filler, incident],
        updatesById,
        systems,
      }),
    })) as { description?: string } | null;
    expect(detail).not.toBeNull();
  });

  test("returns ALL public updates (ignoring the block's maxUpdates cap) + description", async () => {
    const widget = capture();
    const detail = (await widget.resolveDetail!({
      id: "inc-1",
      // maxUpdates: 1 would cap the BLOCK to one update; the detail page ignores it.
      config: { systemIds: ["s1"], maxUpdates: 1 },
      ctx: makeCtx({ incidents: [incident], updatesById, systems }),
    })) as {
      description?: string;
      updates: Array<{ message: string; statusChange?: string }>;
    } | null;
    if (!detail) throw new Error("expected detail");
    // All FIVE public updates, most-recent first; the internal one is dropped.
    expect(detail.updates.map((u) => u.message)).toEqual([
      "u6 public",
      "u5 public",
      "u4 public",
      "u2 public",
      "u1 public",
    ]);
    // createdBy / createdByName never reach the public DTO.
    expect(JSON.stringify(detail.updates)).not.toContain("Alice");
    expect(detail.description).toBe("Full **markdown** postmortem body.");
  });

  test("returns null for an id the page does not surface (anti-enumeration gate)", async () => {
    const widget = capture();
    const detail = await widget.resolveDetail!({
      id: "some-other-incident",
      config: { systemIds: ["s1"] },
      ctx: makeCtx({ incidents: [incident], updatesById, systems }),
    });
    expect(detail).toBeNull();
  });

  test("returns null when nothing is bound (fail closed, no read)", async () => {
    const widget = capture();
    expect(
      await widget.resolveDetail!({ id: "inc-1", config: {}, ctx: noReadCtx }),
    ).toBeNull();
  });

  test("omits description when the incident has none", async () => {
    const widget = capture();
    const detail = (await widget.resolveDetail!({
      id: "inc-1",
      config: { systemIds: ["s1"] },
      ctx: makeCtx({
        incidents: [{ ...incident, description: undefined }],
        updatesById,
        systems,
      }),
    })) as { description?: string } | null;
    if (!detail) throw new Error("expected detail");
    expect(detail.description).toBeUndefined();
  });
});

// The renderer and the public detail page ship in incident-frontend's lean
// public remote. The custom-domain bundle loads no plugin, so unless the widget
// names that remote the incidents block (and its detail page) render nothing.
describe("incidents widget - public renderer remote", () => {
  test("declares its frontend renderer remote for the custom-domain bundle", () => {
    expect(capture().rendererRemote).toBe("@checkstack/incident-frontend");
  });
});

describe("incidents widget - public system name fallback", () => {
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

describe("incidents widget - resolve time", () => {
  const systems = [{ id: "s1", name: "System" }];
  const incident = (resolvedAt: string): IncidentFixture & { resolvedAt: string } => ({
    id: "old",
    title: "Outage",
    status: "resolved",
    severity: "major",
    systemIds: ["s1"],
    createdAt: "2026-01-01T00:00:00Z",
    // Edited today, long after it was resolved.
    updatedAt: new Date().toISOString(),
    resolvedAt,
  });
  const resolve = async (resolvedAt: string, pastMaxAgeDays: number) =>
    (await capture().resolvePublic({
      config: { systemIds: ["s1"], includePast: true, pastMaxAgeDays },
      ctx: makeCtx({ incidents: [incident(resolvedAt)], systems }),
    })) as { incidents: Array<{ resolvedAt?: string }> };

  test("reports when it was resolved, not when it was last edited", async () => {
    const resolvedAt = new Date(Date.now() - 3_600_000).toISOString();
    const { incidents } = await resolve(resolvedAt, 7);
    expect(incidents[0]?.resolvedAt).toBe(resolvedAt);
  });

  test("an edit does not bring an old incident back into the recent ones", async () => {
    const { incidents } = await resolve("2026-01-02T00:00:00Z", 7);
    expect(incidents).toEqual([]);
  });
});
