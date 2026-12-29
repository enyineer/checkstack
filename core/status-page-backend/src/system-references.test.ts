import { Versioned } from "@checkstack/common";
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import type { RpcClient, SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { CacheManager, CacheProvider } from "@checkstack/cache-api";
import type { StatusPageLayout } from "@checkstack/status-page-common";
import {
  buildSystemReferenceIndex,
  changedSystemIds,
  createSystemReferenceCache,
  type SystemReferencePage,
  effectiveReferenceLayout,
  selectSystemReferences,
  SYSTEM_REFERENCE_INDEX_KEY,
  type SystemReferenceCache,
  type SystemReferencePageRow,
} from "./system-references";
import type { WidgetResolveContext } from "@checkstack/status-page-backend-api";
import type {
  RegisteredWidgetType,
  WidgetTypeRegistry,
} from "./widget-registry";
import { StatusPageService } from "./service";
import type * as schema from "./schema";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const logger = { warn: () => {} };

function widget(
  over: Partial<RegisteredWidgetType> & { id: string },
): RegisteredWidgetType {
  return {
    id: over.id,
    qualifiedId: `test.${over.id}`,
    ownerPluginId: "test",
    label: over.label ?? over.id,
    description: "",
    category: "Test",
    binding: "none",
    dtoVersion: 1,
    config: new Versioned({ version: 1, schema: z.unknown() }),
    dtoSchema: z.unknown(),
    boundResources: over.boundResources ?? (() => []),
    resolvePublic: async () => ({}),
    resolveScopedSystems: over.resolveScopedSystems,
    resolveScopedSystemsDetailed: over.resolveScopedSystemsDetailed,
  };
}

function registryOf(widgets: RegisteredWidgetType[]): WidgetTypeRegistry {
  const map = new Map(widgets.map((w) => [w.qualifiedId, w]));
  return {
    register: () => {},
    listSubscriptionCategories: () => [],
    get: (id) => map.get(id),
    list: () => [...map.values()],
  };
}

/** Group expansion lives in the widget: config `{ groupId }` -> members. */
const GROUPS: Record<string, string[]> = { "grp-pay": ["sys-1", "sys-2"] };

const registry = registryOf([
  // Detailed resolver with public labels (health "systemHealth" style).
  widget({
    id: "systems",
    resolveScopedSystemsDetailed: async ({ config }) =>
      (config as { systems: Array<{ id: string; label: string }> }).systems.map(
        (s) => ({ id: s.id, name: s.label }),
      ),
  }),
  // Group-bound widget: the OWNING widget expands the group.
  widget({
    id: "group",
    resolveScopedSystemsDetailed: async ({ config }) =>
      (GROUPS[(config as { groupId: string }).groupId] ?? []).map((id) => ({
        id,
        name: `Payments / ${id}`,
      })),
  }),
  // Only ids (no public names): labeled by the widget's display name.
  widget({
    id: "ids",
    label: "Incident feed",
    resolveScopedSystems: async ({ config }) =>
      new Set((config as { ids: string[] }).ids),
  }),
  // Content widget: shows no system.
  widget({ id: "text" }),
  // A stored config nobody can read any more: shows nothing.
  widget({
    id: "broken",
    boundResources: () => {
      throw new Error("bad config");
    },
    resolveScopedSystemsDetailed: async () => {
      throw new Error("bad config");
    },
  }),
  // The catalog cannot be read right now.
  widget({
    id: "unavailable",
    resolveScopedSystemsDetailed: async () => {
      throw new Error("catalog unavailable");
    },
  }),
]);

const ctx: WidgetResolveContext = {
  rpcClient: { forPlugin: () => ({}) as never },
  cache: ({ loader }) => loader(),
  locale: "en",
  now: new Date(),
};

function block(type: string, config: unknown): StatusPageLayout[number] {
  return { id: `${type}-block`, type: `test.${type}`, config } as StatusPageLayout[number];
}

const rows: SystemReferencePageRow[] = [
  {
    id: "page-public",
    title: "Public status",
    slug: "public",
    // Published: the published snapshot counts, not the draft.
    publishedLayout: [
      block("systems", { systems: [{ id: "sys-1", label: "Checkout" }] }),
      block("group", { groupId: "grp-pay" }),
      block("text", {}),
      block("broken", {}),
    ],
    draftLayout: [block("ids", { ids: ["sys-9"] })],
  },
  {
    id: "page-draft",
    title: "Internal draft",
    slug: "internal",
    publishedLayout: null,
    draftLayout: [block("ids", { ids: ["sys-1", "sys-3"] })],
  },
];

async function index() {
  return buildSystemReferenceIndex({
    rows,
    registry,
    contextFor: () => ctx,
    logger,
  });
}

describe("effectiveReferenceLayout", () => {
  test("published pages use the published snapshot, unpublished the draft", () => {
    expect(effectiveReferenceLayout(rows[0]).published).toBe(true);
    expect(effectiveReferenceLayout(rows[0]).layout).toBe(rows[0].publishedLayout!);
    expect(effectiveReferenceLayout(rows[1])).toEqual({
      layout: rows[1].draftLayout,
      published: false,
    });
  });
});

describe("system reference index", () => {
  test("fails while the systems of a page cannot be read, never 'shows none'", async () => {
    await expect(
      buildSystemReferenceIndex({
        rows: [{ ...rows[0], publishedLayout: [block("unavailable", {})] }],
        registry,
        contextFor: () => ctx,
        logger,
      }),
    ).rejects.toThrow("catalog unavailable");
  });

  test("resolves each widget type through its own resolver", async () => {
    const refs = selectSystemReferences({ index: await index(), systemId: "sys-1" });
    expect(refs.pages).toEqual([
      {
        id: "page-public",
        name: "Public status",
        slug: "public",
        published: true,
        components: [
          { widgetType: "test.systems", label: "Checkout" },
          { widgetType: "test.group", label: "Payments / sys-1" },
        ],
      },
      {
        id: "page-draft",
        name: "Internal draft",
        slug: "internal",
        published: false,
        components: [{ widgetType: "test.ids", label: "Incident feed" }],
      },
    ]);
  });

  test("group membership is expanded by the owning widget", async () => {
    const refs = selectSystemReferences({ index: await index(), systemId: "sys-2" });
    expect(refs.pages.map((p) => p.id)).toEqual(["page-public"]);
    expect(refs.pages[0].components).toEqual([
      { widgetType: "test.group", label: "Payments / sys-2" },
    ]);
  });

  test("draft-only blocks of a published page are not reported", async () => {
    const refs = selectSystemReferences({ index: await index(), systemId: "sys-9" });
    expect(refs.pages).toEqual([]);
  });

  test("a system shown nowhere returns no pages", async () => {
    expect(
      selectSystemReferences({ index: await index(), systemId: "nope" }),
    ).toEqual({ pages: [] });
  });
});

/** Minimal in-memory CacheManager (stands in for the shared provider). */
function memoryCacheManager() {
  const store = new Map<string, unknown>();
  const provider: CacheProvider = {
    get: async <T,>({ key }: { key: string }) => store.get(key) as T | undefined,
    set: async ({ key, value }) => {
      store.set(key, value);
    },
    delete: async ({ key }) => {
      store.delete(key);
    },
    deleteByPrefix: async ({ prefix }) => {
      let n = 0;
      for (const key of [...store.keys()]) {
        if (key.startsWith(prefix)) {
          store.delete(key);
          n++;
        }
      }
      return n;
    },
    has: async ({ key }) => store.has(key),
  };
  const manager = {
    getProvider: () => provider,
    getActivePlugin: () => "memory",
    getPlugins: () => [],
    getPlugin: () => undefined,
    getActiveConfig: () => ({}),
    getConfigView: async () => ({ config: {}, storedSecretFields: [] }),
    setActiveBackend: async () => {},
    shutdown: async () => {},
  } as unknown as CacheManager;
  return { manager, store };
}

describe("system reference cache", () => {
  test("caches the index under one shared key and drops it on invalidate", async () => {
    const { manager, store } = memoryCacheManager();
    const cache = createSystemReferenceCache({ cacheManager: manager, logger });
    let loads = 0;
    const loader = async () => {
      loads++;
      return [];
    };
    await cache.wrapIndex(loader);
    await cache.wrapIndex(loader);
    expect(loads).toBe(1);
    expect([...store.keys()].some((k) => k.endsWith(SYSTEM_REFERENCE_INDEX_KEY))).toBe(true);
    await cache.invalidate();
    await cache.wrapIndex(loader);
    expect(loads).toBe(2);
  });
});

describe("StatusPageService invalidates the index on page writes", () => {
  function countingCache(): SystemReferenceCache & { invalidations: number } {
    const cache = {
      invalidations: 0,
      wrapIndex: (loader: () => Promise<never[]>) => loader(),
      invalidate: async () => {
        cache.invalidations++;
      },
    };
    return cache;
  }

  /** A chain that answers every drizzle call shape the write paths use. */
  function writeDb(row: Record<string, unknown>): SafeDatabase<typeof schema> {
    const result = [row];
    const chain: Record<string, unknown> = {};
    for (const name of ["from", "where", "set", "values"]) {
      chain[name] = () => chain;
    }
    chain.limit = () => Promise.resolve(result);
    chain.returning = () => Promise.resolve(result);
    const runner = {
      select: () => chain,
      insert: () => chain,
      update: () => chain,
      delete: () => chain,
    };
    return {
      ...runner,
      transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(runner),
    } as unknown as SafeDatabase<typeof schema>;
  }

  const row = {
    id: "p1",
    slug: "s",
    title: "T",
    visibility: "public",
    theme: {},
    draftLayout: [],
    publishedLayout: null,
    publishedAt: null,
    publishedEnvironmentIds: null,
    customDomain: null,
    customDomainVerifiedAt: null,
    emailSubscriptionsEnabled: false,
    emailSubscribersHourlyQuota: null,
    emailVerificationRequired: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  test("update, unpublish and remove each drop the cached index", async () => {
    const cache = countingCache();
    const service = new StatusPageService({
      db: writeDb(row),
      registry: registryOf([]),
      rpcClient: stubRpcClient({ forPlugin: () => ({}) as never }),
      logger: { warn: () => {} } as unknown as Logger,
      txtResolver: async () => [],
      primaryHost: null,
      systemRefsCache: cache,
    });
    await service.update({ id: "p1", title: "New" });
    await service.unpublish("p1");
    await service.remove("p1");
    expect(cache.invalidations).toBe(3);
  });
});

describe("changedSystemIds", () => {
  const page = (id: string, systems: string[]): SystemReferencePage => ({
    id,
    name: id,
    slug: id,
    published: true,
    components: [
      {
        widgetType: "test.systems",
        systems: systems.map((s) => ({ id: s, label: s })),
      },
    ],
  });

  test("unions the systems before and after for the written page only", () => {
    expect(
      changedSystemIds({
        before: [page("p1", ["a", "b"]), page("p2", ["z"])],
        after: [page("p1", ["b", "c"]), page("p2", ["y"])],
        pageId: "p1",
      }),
    ).toEqual(["a", "b", "c"]);
  });

  test("a deleted page still reports the systems it showed", () => {
    expect(
      changedSystemIds({
        before: [page("p1", ["a"])],
        after: [],
        pageId: "p1",
      }),
    ).toEqual(["a"]);
  });

  test("a page that shows no system reports nothing", () => {
    expect(changedSystemIds({ before: [], after: [], pageId: "p1" })).toEqual([]);
  });
});

describe("StatusPageService announces system reference changes", () => {
  const row = {
    id: "p1",
    slug: "s",
    title: "T",
    visibility: "public",
    theme: {},
    draftLayout: [],
    publishedLayout: null,
    publishedAt: null,
    publishedEnvironmentIds: null,
    customDomain: null,
    customDomainVerifiedAt: null,
    emailSubscriptionsEnabled: false,
    emailSubscribersHourlyQuota: null,
    emailVerificationRequired: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  function writeDb(): SafeDatabase<typeof schema> {
    const chain: Record<string, unknown> = {};
    for (const name of ["from", "where", "set", "values"]) {
      chain[name] = () => chain;
    }
    chain.limit = () => Promise.resolve([row]);
    chain.returning = () => Promise.resolve([row]);
    chain.then = (resolve: (v: unknown[]) => void) => resolve([]);
    const runner = {
      select: () => chain,
      insert: () => chain,
      update: () => chain,
      delete: () => chain,
    };
    return {
      ...runner,
      transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(runner),
    } as unknown as SafeDatabase<typeof schema>;
  }
  const pageIndex = (systems: string[]): SystemReferencePage[] => [
    {
      id: "p1",
      name: "T",
      slug: "s",
      published: false,
      components: [
        {
          widgetType: "test.systems",
          systems: systems.map((id) => ({ id, label: id })),
        },
      ],
    },
  ];

  function build({
    indexes,
    announce,
    warnings,
  }: {
    indexes: SystemReferencePage[][];
    announce: (args: { pageId: string; systemIds: string[] }) => Promise<void>;
    warnings: string[];
  }) {
    let call = 0;
    const cache: SystemReferenceCache = {
      wrapIndex: async () => indexes[Math.min(call++, indexes.length - 1)]!,
      invalidate: async () => {},
    };
    return new StatusPageService({
      db: writeDb(),
      registry: registryOf([]),
      rpcClient: stubRpcClient({ forPlugin: () => ({}) as never }),
      logger: { warn: (m: string) => warnings.push(m) } as unknown as Logger,
      txtResolver: async () => [],
      primaryHost: null,
      systemRefsCache: cache,
      onSystemReferencesChanged: announce,
    });
  }

  test("announces the union of the old and the new systems", async () => {
    const announced: Array<{ pageId: string; systemIds: string[] }> = [];
    const service = build({
      indexes: [pageIndex(["a"]), pageIndex(["b"])],
      announce: async (change) => {
        announced.push(change);
      },
      warnings: [],
    });
    await service.update({ id: "p1", title: "New" });
    expect(announced).toEqual([{ pageId: "p1", systemIds: ["a", "b"] }]);
  });

  test("a failing announcement is logged and never fails the write", async () => {
    const warnings: string[] = [];
    const service = build({
      indexes: [pageIndex(["a"])],
      announce: async () => {
        throw new Error("bus down");
      },
      warnings,
    });
    await service.unpublish("p1");
    expect(warnings[0]).toContain("bus down");
  });
});

describe("pages that lose their last system by a catalog edit", () => {
  const GROUP = "catalog.group";
  const bindingRegistry = registryOf([
    widget({
      id: "group",
      boundResources: (config) => [
        { resourceType: GROUP, resourceId: (config as { groupId: string }).groupId },
      ],
      resolveScopedSystems: async ({ config }) =>
        new Set(GROUPS[(config as { groupId: string }).groupId] ?? []),
    }),
    widget({
      id: "system",
      boundResources: (config) => [
        {
          resourceType: "catalog.system",
          resourceId: (config as { systemId: string }).systemId,
        },
      ],
      resolveScopedSystems: async ({ config }) =>
        new Set([(config as { systemId: string }).systemId]),
    }),
  ]);

  const leave = async ({
    layout,
    container = { type: GROUP, id: "grp-pay" },
    systemIds,
    publishedEnvironmentIds = null,
  }: {
    layout: StatusPageLayout;
    container?: { type: string; id: string };
    systemIds: string[];
    publishedEnvironmentIds?: string[] | null;
  }) => {
    const row = {
      id: "p1",
      title: "T",
      slug: "s",
      draftLayout: layout,
      publishedLayout: null,
      publishedEnvironmentIds,
    };
    const read = Object.assign(Promise.resolve([row]), {
      where: async () => [row],
    });
    const service = new StatusPageService({
      db: {
        select: () => ({ from: () => read }),
      } as unknown as SafeDatabase<typeof schema>,
      registry: bindingRegistry,
      rpcClient: stubRpcClient({ forPlugin: () => ({}) as never }),
      logger: { warn: () => {} } as unknown as Logger,
      txtResolver: async () => [],
      primaryHost: null,
    });
    return service.listPagesLosingSystems({ container, systemIds });
  };

  const showsGroup = [block("group", { groupId: "grp-pay" })];

  test("names the page only when nothing it shows is left", async () => {
    expect(await leave({ layout: showsGroup, systemIds: ["sys-1", "sys-2"] })).toEqual(["p1"]);
    expect(await leave({ layout: showsGroup, systemIds: ["sys-1"] })).toEqual([]);
  });

  test("leaves a page alone that names the system itself or does not show the group", async () => {
    const both = [...showsGroup, block("system", { systemId: "sys-1" })];
    expect(await leave({ layout: both, systemIds: ["sys-1", "sys-2"] })).toEqual([]);
    expect(
      await leave({
        layout: showsGroup,
        container: { type: GROUP, id: "other" },
        systemIds: ["sys-1", "sys-2"],
      }),
    ).toEqual([]);
  });

  test("follows the environments the page publishes", async () => {
    const args = {
      layout: [block("system", { systemId: "sys-1" })],
      container: { type: "catalog.environment", id: "prod" },
      systemIds: ["sys-1"],
    };
    expect(await leave({ ...args, publishedEnvironmentIds: ["prod"] })).toEqual(["p1"]);
    expect(await leave(args)).toEqual([]);
  });
});
