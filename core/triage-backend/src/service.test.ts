import { describe, expect, it, mock } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { access } from "@checkstack/common";
import type { TriageIssueDraft } from "@checkstack/triage-common";
import type { TriageAckStore } from "./ack-store";
import type { StoredAck, StoredSnooze } from "./aggregate";
import { createTriageRegistry } from "./registry";
import {
  createDebouncedEmitter,
  createTriageService,
  TriageInputError,
  type TriageSourceCache,
} from "./service";
import type { SystemAccessResolver } from "./gate";
import { createTriageChangeNotifier } from "./extension-points";

const meta = { pluginId: "test" };
const NOW = new Date("2026-12-07T12:00:00Z");
const hcRule = access("status", "read", "s", { pluginId: "healthcheck" });
const incRule = access("incident", "read", "i", { pluginId: "incident" });

const admin: AuthUser = {
  type: "user",
  id: "admin",
  accessRules: ["healthcheck.status.read", "incident.incident.read"],
};
const teamUser: AuthUser = { type: "user", id: "member", accessRules: [] };

function memoryCache(): TriageSourceCache & { loads: string[] } {
  const store = new Map<string, TriageIssueDraft[]>();
  const loads: string[] = [];
  return {
    loads,
    async read({ sourceId, load }) {
      const hit = store.get(sourceId);
      if (hit) return hit;
      loads.push(sourceId);
      const value = await load();
      store.set(sourceId, value);
      return value;
    },
    async evict({ sourceId }) {
      store.delete(sourceId);
    },
  };
}

function memoryStore(): TriageAckStore & {
  acks: Map<string, StoredAck>;
  snoozes: Map<string, Map<string, StoredSnooze>>;
} {
  const acks = new Map<string, StoredAck>();
  const snoozes = new Map<string, Map<string, StoredSnooze>>();
  return {
    acks,
    snoozes,
    listAcks: async () => new Map(acks),
    upsertAck: async ({ systemId, userId, userName, fingerprint, note, at }) => {
      const ack = { byUserId: userId, byName: userName, at: at.toISOString(), note, fingerprint };
      acks.set(systemId, ack);
      return ack;
    },
    deleteAcks: async ({ systemIds }) => {
      for (const id of systemIds) acks.delete(id);
    },
    listSnoozes: async ({ userId }) => new Map(snoozes.get(userId) ?? []),
    upsertSnooze: async ({ userId, systemId, until, fingerprint }) => {
      const mine = snoozes.get(userId) ?? new Map();
      mine.set(systemId, { until: until.toISOString(), fingerprint });
      snoozes.set(userId, mine);
    },
    deleteSnooze: async ({ userId, systemId }) => {
      snoozes.get(userId)?.delete(systemId);
    },
    deleteExpiredSnoozes: async () => {},
    deleteForUser: async ({ userId }) => {
      snoozes.delete(userId);
    },
  };
}

const grantsResolver = (grants: string[]): SystemAccessResolver => ({
  accessibleSystemIds: async ({ systemIds }) =>
    systemIds.filter((id) => grants.includes(id)),
});

function setup({
  hcDrafts = [
    { systemId: "s1", dedupeKey: "c1", severity: "error", title: "Check failing" },
    { systemId: "s2", dedupeKey: "c1", severity: "warn", title: "Check degraded" },
  ] as TriageIssueDraft[],
  incidentRead = async (): Promise<TriageIssueDraft[]> => [],
  grants = [] as string[],
} = {}) {
  const registry = createTriageRegistry();
  const hcRead = mock(async () => hcDrafts);
  registry.addSource(
    { sourceId: "healthcheck", kind: "check", accessRule: hcRule, readAll: hcRead },
    meta,
  );
  registry.addSource(
    { sourceId: "incident", kind: "incident", accessRule: incRule, readAll: incidentRead },
    meta,
  );
  registry.setDirectory(
    {
      describeSystems: async ({ systemIds }) =>
        systemIds.map((id) => ({ id, name: `name-${id}`, href: `/s/${id}`, ownerTeam: null })),
      countReadableSystems: async () => 10,
    },
    meta,
  );
  const cache = memoryCache();
  const store = memoryStore();
  const emitted: Array<{ systemIds?: string[] }> = [];
  const service = createTriageService({
    registry,
    cache,
    store,
    resolver: grantsResolver(grants),
    emitChanged: (args) => emitted.push(args),
    logger: { warn: () => {} },
    now: () => NOW,
  });
  return { registry, service, cache, store, emitted, hcRead };
}

describe("TriageService.getIssues", () => {
  it("aggregates, describes and counts for a global holder", async () => {
    const { service } = setup();
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.groups.map((g) => g.systemId)).toEqual(["s1", "s2"]);
    expect(out.groups[0].systemName).toBe("name-s1");
    expect(out.scope).toBe("all");
    expect(out.availableScopes).toEqual(["all"]);
    expect(out.healthy.count).toBe(8);
    expect(out.totals).toEqual({ issues: 2, systems: 2, folded: 2 });
    expect(out.checkedSources).toEqual(["healthcheck", "incident"]);
    expect(out.generatedAt).toBe(NOW.toISOString());
  });

  it("caches each source once and re-reads after notifyChanged", async () => {
    const { service, cache, emitted, hcRead } = setup();
    await service.getIssues({ principal: admin, input: {} });
    await service.getIssues({ principal: teamUser, input: {} });
    expect(hcRead).toHaveBeenCalledTimes(1);
    await service.notifyChanged({ sourceId: "healthcheck", systemIds: ["s1"] });
    expect(emitted).toEqual([{ systemIds: ["s1"] }]);
    await service.getIssues({ principal: admin, input: {} });
    expect(hcRead).toHaveBeenCalledTimes(2);
    expect(cache.loads.filter((s) => s === "healthcheck")).toHaveLength(2);
  });

  it("gates per principal: a team member sees only granted systems", async () => {
    const { service } = setup({ grants: ["s2"] });
    const out = await service.getIssues({ principal: teamUser, input: {} });
    expect(out.groups.map((g) => g.systemId)).toEqual(["s2"]);
    // The incident source reported nothing: checked, not inaccessible.
    expect(out.inaccessibleSources).toEqual([]);
  });

  it("a failing source is reported, never breaks the call", async () => {
    const { service } = setup({
      incidentRead: async () => {
        throw new Error("db down");
      },
    });
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.failedSources).toEqual(["incident"]);
    expect(out.groups).toHaveLength(2);
  });

  it("narrows to given systems and ignores the scope", async () => {
    const { service } = setup();
    const out = await service.getIssues({
      principal: admin,
      input: { systemId: "s2", scope: "teams" },
    });
    expect(out.groups.map((g) => g.systemId)).toEqual(["s2"]);
    expect(out.healthy.count).toBe(0);
  });

  it("defaults to My teams when the caller's teams own systems", async () => {
    const { service, registry } = setup();
    registry.addScope(
      { scope: "teams", resolveSystemIds: async () => ["s2", "s9"] },
      meta,
    );
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.scope).toBe("teams");
    expect(out.groups.map((g) => g.systemId)).toEqual(["s2"]);
    expect(out.healthy.count).toBe(1);
    expect(out.availableScopes).toEqual(["teams", "all"]);
  });

  it("falls back to All when the caller has no teams, or the scope is unknown", async () => {
    const { service, registry } = setup();
    registry.addScope({ scope: "teams", resolveSystemIds: async () => null }, meta);
    expect((await service.getIssues({ principal: admin, input: {} })).scope).toBe("all");
    expect(
      (await service.getIssues({ principal: admin, input: { scope: "starred" } })).scope,
    ).toBe("all");
  });
});

describe("acknowledge and snooze", () => {
  it("ack is shared, signalled, and auto-clears once the system recovers", async () => {
    const drafts: TriageIssueDraft[] = [
      { systemId: "s1", dedupeKey: "c1", severity: "error", title: "x" },
    ];
    const { service, store, emitted, cache } = setup({ hcDrafts: drafts });
    await service.acknowledge({ userId: "admin", userName: "Ada", systemId: "s1", note: "on it" });
    expect(emitted).toEqual([{ systemIds: ["s1"] }]);
    expect(store.acks.get("s1")?.fingerprint).toBe("healthcheck:error");

    const seenByOther = await service.getIssues({ principal: admin, input: {} });
    expect(seenByOther.groups[0].acknowledgement).toMatchObject({ byName: "Ada", note: "on it" });

    drafts.length = 0; // recovered
    await cache.evict({ sourceId: "healthcheck" });
    await service.getIssues({ principal: admin, input: {} });
    expect(store.acks.has("s1")).toBe(false);
  });

  it("ack is dropped when the system escalates", async () => {
    const drafts: TriageIssueDraft[] = [
      { systemId: "s1", dedupeKey: "c1", severity: "warn", title: "x" },
    ];
    const { service, store, cache } = setup({ hcDrafts: drafts });
    await service.acknowledge({ userId: "admin", userName: "Ada", systemId: "s1", note: null });
    drafts[0] = { ...drafts[0], severity: "error" };
    await cache.evict({ sourceId: "healthcheck" });
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.groups[0].acknowledgement).toBeNull();
    expect(store.acks.has("s1")).toBe(false);
  });

  it("does not clean up acks while a source failed (it might just be unreadable)", async () => {
    const { service, store } = setup({
      incidentRead: async () => {
        throw new Error("down");
      },
    });
    store.acks.set("gone", { byUserId: "u", byName: "n", at: "x", note: null, fingerprint: "" });
    await service.getIssues({ principal: admin, input: {} });
    expect(store.acks.has("gone")).toBe(true);
  });

  it("snooze is personal and validated", async () => {
    const { service } = setup();
    const until = new Date(NOW.getTime() + 3_600_000);
    await service.snooze({ userId: "admin", systemId: "s1", until });
    const mine = await service.getIssues({ principal: admin, input: {} });
    expect(mine.groups.map((g) => g.systemId)).toEqual(["s2"]);
    expect(mine.snoozed).toBe(1);
    const theirs = await service.getIssues({
      principal: { ...admin, id: "someone-else" } as AuthUser,
      input: {},
    });
    expect(theirs.groups).toHaveLength(2);

    await expect(
      service.snooze({ userId: "admin", systemId: "s1", until: new Date(NOW.getTime() - 1) }),
    ).rejects.toBeInstanceOf(TriageInputError);
    await expect(
      service.snooze({
        userId: "admin",
        systemId: "s1",
        until: new Date(NOW.getTime() + 8 * 24 * 3_600_000),
      }),
    ).rejects.toBeInstanceOf(TriageInputError);

    await service.unsnooze({ userId: "admin", systemId: "s1" });
    expect((await service.getIssues({ principal: admin, input: {} })).groups).toHaveLength(2);
  });

  it("getIssueCount counts unacknowledged visible groups", async () => {
    const { service } = setup();
    await service.acknowledge({ userId: "admin", userName: "Ada", systemId: "s2", note: null });
    expect(await service.getIssueCount({ principal: admin })).toEqual({
      unacknowledged: 1,
      total: 2,
      worstStatus: "down",
      scope: "all",
    });
  });
});

describe("legacy contributors", () => {
  it("are read per principal and merged", async () => {
    const { service, registry } = setup();
    registry.addLegacy({
      sourceId: "thirdparty",
      read: async () => ({
        accessible: true,
        signals: { s3: [{ source: "thirdparty", tone: "warn", label: "Odd" }] },
      }),
    });
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.groups.map((g) => g.systemId)).toContain("s3");
    expect(out.checkedSources).toContain("thirdparty");
  });

  it("a native source wins over a legacy one with the same id", () => {
    const { registry } = setup();
    registry.addLegacy({
      sourceId: "healthcheck",
      read: async () => ({ accessible: true, signals: {} }),
    });
    expect(registry.legacy).toHaveLength(0);
  });
});

describe("getMyTasks", () => {
  it("collects tasks per source, soonest first, with per-source coverage", async () => {
    const { service, registry } = setup();
    registry.addTaskSource(
      {
        sourceId: "maintenance",
        readForPrincipal: async () => ({
          accessible: true,
          tasks: [
            { localId: "m2", kind: "maintenance_soon", title: "later", dueAt: "2026-12-07T20:00:00Z" },
            { localId: "m1", kind: "maintenance_soon", title: "soon", dueAt: "2026-12-07T13:00:00Z" },
          ],
        }),
      },
      meta,
    );
    registry.addTaskSource(
      { sourceId: "automation", readForPrincipal: async () => ({ accessible: false, tasks: [] }) },
      meta,
    );
    registry.addTaskSource(
      {
        sourceId: "incident",
        readForPrincipal: async () => {
          throw new Error("x");
        },
      },
      meta,
    );
    const out = await service.getMyTasks({ principal: admin });
    expect(out.tasks.map((t) => t.id)).toEqual(["maintenance:m1", "maintenance:m2"]);
    expect(out.checkedSources).toEqual(["maintenance"]);
    expect(out.inaccessibleSources).toEqual(["automation"]);
    expect(out.failedSources).toEqual(["incident"]);
  });
});

describe("registry", () => {
  it("rejects duplicate sources, scopes and directories", () => {
    const registry = createTriageRegistry();
    const source = { sourceId: "x", kind: "other" as const, accessRule: hcRule, readAll: async () => [] };
    registry.addSource(source, meta);
    expect(() => registry.addSource(source, meta)).toThrow();
    registry.addScope({ scope: "teams", resolveSystemIds: async () => [] }, meta);
    expect(() =>
      registry.addScope({ scope: "teams", resolveSystemIds: async () => [] }, meta),
    ).toThrow();
    registry.setDirectory({ describeSystems: async () => [] }, meta);
    expect(() => registry.setDirectory({ describeSystems: async () => [] }, meta)).toThrow();
  });
});

describe("createDebouncedEmitter", () => {
  it("coalesces a burst into one payload with the union of systems", () => {
    const emit = mock((_payload: { systemIds?: string[] }) => {});
    const emitter = createDebouncedEmitter({ emit, delayMs: 10_000 });
    emitter.schedule({ systemIds: ["b"] });
    emitter.schedule({ systemIds: ["a", "b"] });
    emitter.flush();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toEqual({ systemIds: ["a", "b"] });
  });

  it("an unscoped change widens the payload to everything", () => {
    const emit = mock((_payload: { systemIds?: string[] }) => {});
    const emitter = createDebouncedEmitter({ emit, delayMs: 10_000 });
    emitter.schedule({ systemIds: ["a"] });
    emitter.schedule({});
    emitter.flush();
    expect(emit.mock.calls[0][0]).toEqual({});
  });
});

describe("createTriageChangeNotifier", () => {
  it("fans out to listeners and swallows listener errors", () => {
    const notifier = createTriageChangeNotifier();
    const seen: Array<string[] | undefined> = [];
    notifier.subscribe(() => {
      throw new Error("boom");
    });
    notifier.subscribe(({ systemIds }) => seen.push(systemIds));
    notifier.notify({ systemIds: ["x"] });
    notifier.notify();
    expect(seen).toEqual([["x"], undefined]);
  });

  it("buffers nothing without listeners", () => {
    const notifier = createTriageChangeNotifier();
    expect(() => notifier.notify()).not.toThrow();
  });
});
