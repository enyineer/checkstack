import { describe, expect, it, mock } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { defineAccessRule, testPluginMetadata } from "@checkstack/common";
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
import { type TriageSystemDirectory } from "@checkstack/triage-backend-api/host";
import {
  createGuestPrincipal,
  type SystemAccessResolver,
  type TriageIssueSource,
} from "@checkstack/triage-backend-api";
import { createTriageChangeNotifier } from "@checkstack/triage-backend-api";
import { resolution, testKind, testScope } from "./kinds.test-utils";

const meta = testPluginMetadata({ pluginId: "test" });
const NOW = new Date("2026-12-07T12:00:00Z");
const hcRule = defineAccessRule({ plugin: testPluginMetadata({ pluginId: "healthcheck" }), label: "Status", labelPlural: "Statuses", resource: "status", level: "read", description: "s" });
const incRule = defineAccessRule({ plugin: testPluginMetadata({ pluginId: "incident" }), label: "Incident", labelPlural: "Incidents", resource: "incident", level: "read", description: "i" });

const admin: AuthUser = {
  type: "user",
  id: "admin",
  accessRules: ["triage.issues.read", "healthcheck.status.read", "incident.incident.read"],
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
    deleteJudgedAcks: async ({ acks: judged }) => {
      for (const { systemId, ack } of judged) {
        const current = acks.get(systemId);
        if (current?.fingerprint === ack.fingerprint && current.at === ack.at) acks.delete(systemId);
      }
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
    deleteForSystem: async ({ systemId }) => {
      acks.delete(systemId);
      for (const mine of snoozes.values()) mine.delete(systemId);
    },
    deleteStaleSnoozes: async ({ now }) => {
      let removed = 0;
      for (const mine of snoozes.values()) {
        for (const [systemId, snooze] of mine) {
          if (new Date(snooze.until).getTime() <= now.getTime()) {
            mine.delete(systemId);
            removed++;
          }
        }
      }
      return removed;
    },
  };
}

const grantsResolver = (grants: string[]): SystemAccessResolver => ({
  accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) =>
    hasGlobalAccess ? systemIds : systemIds.filter((id) => grants.includes(id)),
});

function setup({
  hcDrafts = [
    { systemId: "s1", dedupeKey: "c1", severity: "error", title: "Check failing" },
    { systemId: "s2", dedupeKey: "c1", severity: "warn", title: "Check degraded" },
  ] as TriageIssueDraft[],
  incidentRead = async (): Promise<TriageIssueDraft[]> => [],
  grants = [] as string[],
  directoryExtras = {} as Partial<TriageSystemDirectory>,
} = {}) {
  const registry = createTriageRegistry();
  const hcRead = mock(async () => hcDrafts);
  registry.addSource({ source: { id: "test.healthcheck", label: "Test title", kinds: [testKind("test.check")], accessRule: hcRule, readAll: hcRead }, owner: meta });
  registry.addSource({ source: { id: "test.incident", label: "Test title", kinds: [testKind("test.incident")], accessRule: incRule, readAll: incidentRead }, owner: meta });
  registry.setDirectory({ directory: {
      describeSystems: async ({ systemIds }) =>
        systemIds.map((id) => ({ id, name: `name-${id}`, href: `/s/${id}`, ownerTeam: null })),
      countReadableSystems: async () => 10,
      ...directoryExtras,
    }, owner: meta });
  const cache = memoryCache();
  const store = memoryStore();
  const emitted: Array<{ systemIds?: string[] }> = [];
  const clock = { elapsedMs: 0 };
  const service = createTriageService({
    registry,
    cache,
    store,
    resolver: grantsResolver(grants),
    emitChanged: (args) => emitted.push(args),
    logger: { warn: () => {} },
    now: () => new Date(NOW.getTime() + clock.elapsedMs),
  });
  return { registry, service, cache, store, emitted, hcRead, clock };
}

describe("TriageService.getIssues: no data is not Up", () => {
  const ids = ["s1", "s2", "s3", "s4", "s5"];
  const noChecks = (systemIds: string[]) => ({
    id: "test.no-checks",
    label: "without checks",
    unmeasured: true,
    describe: async () => ({ systemIds }),
  });

  it("counts systems without checks as no data, never as Up", async () => {
    const { service, registry } = setup({
      directoryExtras: { listReadableSystemIds: async () => ids, countReadableSystems: async () => ids.length },
    });
    registry.addCoverageGap({ gap: noChecks(["s3", "s4"]), owner: meta });
    const out = await service.getIssues({ principal: admin, input: {} });
    // s1 and s2 have problems, s3 and s4 have no checks: one system is Up.
    expect(out.healthy).toEqual({ count: 1, noData: 2 });
  });

  it("does not subtract a no-check system twice when it also has a problem", async () => {
    const { service, registry } = setup({
      directoryExtras: { listReadableSystemIds: async () => ids, countReadableSystems: async () => ids.length },
    });
    registry.addCoverageGap({ gap: noChecks(["s1", "s5"]), owner: meta });
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.healthy).toEqual({ count: 2, noData: 1 });
  });

  it("is unknown (never an optimistic Up) when the coverage read fails", async () => {
    const { service, registry } = setup({
      directoryExtras: { listReadableSystemIds: async () => ids, countReadableSystems: async () => ids.length },
    });
    registry.addCoverageGap({
      gap: { ...noChecks([]), describe: async () => { throw new Error("db down"); } },
      owner: meta,
    });
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.healthy).toEqual({ count: null, noData: null });
  });
});

describe("TriageService.getIssues", () => {
  it("aggregates, describes and counts for a global holder", async () => {
    const { service } = setup();
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.groups.map((g) => g.systemId)).toEqual(["s1", "s2"]);
    expect(out.groups[0].systemName).toBe("name-s1");
    expect(out.scope).toBe("all");
    expect(out.availableScopes.map((o) => o.id)).toEqual(["all"]);
    expect(out.healthy.count).toBe(8);
    expect(out.totals).toEqual({ issues: 2, systems: 2, folded: 2 });
    expect(out.checkedSources).toEqual(["test.healthcheck", "test.incident"]);
    expect(out.generatedAt).toBe(NOW.toISOString());
  });

  it("caches each source once and re-reads after notifyChanged", async () => {
    const { service, cache, emitted, hcRead } = setup();
    await service.getIssues({ principal: admin, input: {} });
    await service.getIssues({ principal: teamUser, input: {} });
    expect(hcRead).toHaveBeenCalledTimes(1);
    await service.notifyChanged({ sourceId: "test.healthcheck", systemIds: ["s1"] });
    expect(emitted).toEqual([{ systemIds: ["s1"] }]);
    await service.getIssues({ principal: admin, input: {} });
    expect(hcRead).toHaveBeenCalledTimes(2);
    expect(cache.loads.filter((s) => s === "test.healthcheck")).toHaveLength(2);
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
    expect(out.failedSources).toEqual(["test.incident"]);
    expect(out.groups).toHaveLength(2);
  });

  it("names a failed source separately when its issues count for visitors", async () => {
    const failing = async (): Promise<TriageIssueDraft[]> => {
      throw new Error("db down");
    };
    const { service, registry } = setup({ incidentRead: failing });
    const visible = { ...testKind("test.public"), id: "test.public", countsForVisitors: true };
    registry.addSource({ source: { id: "test.public", label: "Public", kinds: [visible], accessRule: hcRule, readAll: failing }, owner: meta });
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.failedSources.toSorted()).toEqual(["test.incident", "test.public"]);
    expect(out.failedSourcesForVisitors).toEqual(["test.public"]);
  });

  it("narrows to given systems and ignores the scope", async () => {
    const { service } = setup();
    const out = await service.getIssues({
      principal: admin,
      input: { systemId: "s2", scope: "test.teams" },
    });
    expect(out.groups.map((g) => g.systemId)).toEqual(["s2"]);
    expect(out.healthy.count).toBe(0);
  });

  it("defaults to My teams when the caller's teams own systems", async () => {
    const { service, registry } = setup();
    registry.addScope({ provider: testScope({ scope: "test.teams", resolveSystemIds: async () => resolution(["s2", "s9"]), defaultCandidate: true }), owner: meta });
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.scope).toBe("test.teams");
    expect(out.groups.map((g) => g.systemId)).toEqual(["s2"]);
    expect(out.healthy.count).toBe(1);
    expect(out.availableScopes.map((o) => o.id)).toEqual(["test.teams", "all"]);
  });

  it("falls back to All when the caller has no teams, or the scope is unknown", async () => {
    const { service, registry } = setup();
    registry.addScope({ provider: testScope({ scope: "test.teams", resolveSystemIds: async () => resolution(null), defaultCandidate: true }), owner: meta });
    expect((await service.getIssues({ principal: admin, input: {} })).scope).toBe("all");
    expect(
      (await service.getIssues({ principal: admin, input: { scope: "test.starred" } })).scope,
    ).toBe("all");
  });

  it("keeps an explicitly chosen My teams for a caller with no teams, as an empty scope", async () => {
    const { service, registry } = setup();
    registry.addScope({ provider: testScope({ scope: "test.teams", resolveSystemIds: async () => resolution(null), defaultCandidate: true }), owner: meta });
    const out = await service.getIssues({ principal: admin, input: { scope: "test.teams" } });
    expect(out.scope).toBe("test.teams");
    expect(out.groups).toEqual([]);
    expect(out.healthy.count).toBe(0);
  });

  it("falls back to All when the teams scope provider fails", async () => {
    const { service, registry } = setup();
    registry.addScope({ provider: testScope({
        scope: "test.teams",
        resolveSystemIds: async () => {
          throw new Error("down");
        },
      }), owner: meta });
    const out = await service.getIssues({ principal: admin, input: { scope: "test.teams" } });
    expect(out.scope).toBe("all");
  });
});

describe("TriageService.getIssues: private systems and honest coverage", () => {
  const readableOnly = (ids: string[]): Partial<TriageSystemDirectory> => ({
    listReadableSystemIds: async () => ids,
    countReadableSystems: async () => ids.length,
  });

  it("drops issues, names and counts of systems the caller cannot read", async () => {
    // admin holds the source rules globally but cannot read s2 (team-private).
    const { service } = setup({ directoryExtras: readableOnly(["s1", "s3"]) });
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.groups.map((g) => g.systemId)).toEqual(["s1"]);
    expect(out.groups.map((g) => g.systemName)).not.toContain("name-s2");
    expect(out.totals.systems).toBe(1);
    // 2 readable systems, 1 with a problem.
    expect(out.healthy.count).toBe(1);
  });

  it("leaves out an issue caused by a system the caller cannot read", async () => {
    const hcDrafts: TriageIssueDraft[] = [
      {
        systemId: "s1",
        dedupeKey: "hidden",
        causedBySystemId: "hidden",
        severity: "error",
        title: "Project Falcon DB is down",
      },
      {
        systemId: "s3",
        dedupeKey: "s1",
        causedBySystemId: "s1",
        severity: "error",
        title: "Checkout is down",
      },
    ];
    const { service } = setup({
      hcDrafts,
      directoryExtras: readableOnly(["s1", "s3"]),
    });
    const guest = createGuestPrincipal({
      accessRules: ["triage.issues.read", "healthcheck.status.read"],
    });
    for (const principal of [admin, guest]) {
      const out = await service.getIssues({ principal, input: {} });
      expect(JSON.stringify(out)).not.toContain("Falcon");
      expect(JSON.stringify(out)).not.toContain("hidden");
      expect(out.groups.map((g) => g.systemId)).toEqual(["s3"]);
      // s1 has a problem the caller cannot see, so it is not counted as up.
      expect(out.healthy.count).toBe(0);
    }
    const reader = setup({
      hcDrafts,
      directoryExtras: readableOnly(["s1", "s3", "hidden"]),
    });
    const full = await reader.service.getIssues({ principal: admin, input: {} });
    expect(JSON.stringify(full)).toContain("Project Falcon DB is down");
  });

  it("a named system the caller cannot read yields nothing", async () => {
    const { service } = setup({ directoryExtras: readableOnly(["s1"]) });
    const out = await service.getIssues({
      principal: admin,
      input: { systemIds: ["s2"] },
    });
    expect(out.groups).toEqual([]);
  });

  it("getIssueCount only counts readable systems", async () => {
    const { service } = setup({ directoryExtras: readableOnly(["s1"]) });
    const out = await service.getIssueCount({ principal: admin });
    expect(out.total).toBe(1);
  });

  it("reports an error, not an all-clear, when the directory cannot answer", async () => {
    const { service } = setup({
      directoryExtras: {
        listReadableSystemIds: async () => {
          throw new Error("catalog down");
        },
      },
    });
    await expect(
      service.getIssues({ principal: admin, input: {} }),
    ).rejects.toThrow("catalog down");
    await expect(
      service.getWall({ principal: admin, input: {} }),
    ).rejects.toThrow("catalog down");
    await expect(
      service.searchWallLinkSystems({ principal: admin }),
    ).rejects.toThrow("catalog down");
  });

  it("does not count a system whose only problem is in a source the caller cannot read as healthy", async () => {
    const { service } = setup({
      hcDrafts: [],
      incidentRead: async () => [
        { systemId: "s2", dedupeKey: "i1", severity: "error", title: "Down" },
      ],
      directoryExtras: readableOnly(["s1", "s2", "s3", "s4"]),
    });
    // Holds the health-check rule only: the incident source is hidden.
    const hcOnly: AuthUser = {
      type: "user",
      id: "u",
      accessRules: ["triage.issues.read", "healthcheck.status.read"],
    };
    const out = await service.getIssues({ principal: hcOnly, input: {} });
    expect(out.inaccessibleSources).toEqual(["test.incident"]);
    expect(out.groups).toEqual([]);
    // 4 readable systems, none visibly broken, but s2 has a hidden problem.
    expect(out.healthy.count).toBe(3);
  });

  it("reports healthy as unknown when a source failed", async () => {
    const { service } = setup({
      incidentRead: async () => {
        throw new Error("db down");
      },
      directoryExtras: readableOnly(["s1", "s2", "s3"]),
    });
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.failedSources).toEqual(["test.incident"]);
    expect(out.healthy.count).toBeNull();
  });

  it("returns a readable label for every source, from its title", async () => {
    const { service, registry } = setup();
    registry.addSource({ source: {
        id: "test.dependency",
        label: "Dependency problems",
        kinds: [testKind("test.dependency")],
        accessRule: defineAccessRule({ plugin: testPluginMetadata({ pluginId: "dependency" }), label: "Dependency", labelPlural: "Dependencies", resource: "dependency", level: "read", description: "d" }),
        readAll: async () => [
          { systemId: "s1", dedupeKey: "d1", severity: "warn", title: "Upstream down" },
        ],
      }, owner: meta });
    const out = await service.getIssues({ principal: admin, input: {} });
    expect(out.inaccessibleSources).toEqual(["test.dependency"]);
    expect(out.sourceLabels?.["test.dependency"]).toBe("Dependency problems");
    // Every source declares its title (required): the label is that title, never the id.
    expect(out.sourceLabels?.["test.healthcheck"]).toBe("Test title");
  });

  it("getMyTasks drops tasks of unreadable systems and labels its sources", async () => {
    const { service, registry } = setup({
      directoryExtras: readableOnly(["s1"]),
    });
    registry.addTaskSource({ source: {
        id: "test.maintenance",
        kinds: [{ id: "test.task", label: "Task" }],
        label: "Maintenance",
        readForPrincipal: async () => ({
          accessible: true,
          tasks: [
            { localId: "a", kind: "test.task", title: "readable", systemId: "s1" },
            { localId: "b", kind: "test.task", title: "private", systemId: "s2" },
            { localId: "c", kind: "test.task", title: "no system" },
          ],
        }),
      }, owner: meta });
    registry.addTaskSource({ source: {
        id: "test.automation",
        kinds: [{ id: "test.task", label: "Task" }],
        label: "Automation runs",
        readForPrincipal: async () => ({ accessible: false, tasks: [] }),
      }, owner: meta });
    const out = await service.getMyTasks({ principal: admin });
    expect(out.tasks.map((t) => t.title).sort()).toEqual(["no system", "readable"]);
    expect(out.sourceLabels?.["test.automation"]).toBe("Automation runs");
  });
});

describe("acknowledge and snooze", () => {
  it("ack is shared, signaled, and auto-clears once the system recovers", async () => {
    const drafts: TriageIssueDraft[] = [
      { systemId: "s1", dedupeKey: "c1", severity: "error", title: "x" },
    ];
    const { service, store, emitted, cache, clock } = setup({ hcDrafts: drafts });
    await service.acknowledge({ userId: "admin", userName: "Ada", systemId: "s1", note: "on it" });
    expect(emitted).toEqual([{ systemIds: ["s1"] }]);
    expect(store.acks.get("s1")?.fingerprint).toBe("test.healthcheck:error");

    const seenByOther = await service.getIssues({ principal: admin, input: {} });
    expect(seenByOther.groups[0].acknowledgement).toMatchObject({ byName: "Ada", note: "on it" });

    drafts.length = 0; // recovered
    await cache.evict({ sourceId: "test.healthcheck" });
    clock.elapsedMs = 20_000;
    await service.getIssues({ principal: admin, input: {} });
    expect(store.acks.has("s1")).toBe(false);
  });

  it("ack is dropped when the system escalates", async () => {
    const drafts: TriageIssueDraft[] = [
      { systemId: "s1", dedupeKey: "c1", severity: "warn", title: "x" },
    ];
    const { service, store, cache, clock } = setup({ hcDrafts: drafts });
    await service.acknowledge({ userId: "admin", userName: "Ada", systemId: "s1", note: null });
    drafts[0] = { ...drafts[0], severity: "error" };
    await cache.evict({ sourceId: "test.healthcheck" });
    clock.elapsedMs = 20_000;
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
      systemStatuses: { s1: "down", s2: "degraded" },
    });
  });
});

describe("getMyTasks", () => {
  it("collects tasks per source, soonest first, with per-source coverage", async () => {
    const { service, registry } = setup();
    registry.addTaskSource({ source: {
        id: "test.maintenance", label: "Test title",
        kinds: [{ id: "test.task", label: "Task" }],
        readForPrincipal: async () => ({
          accessible: true,
          tasks: [
            { localId: "m2", kind: "test.task", title: "later", dueAt: "2026-12-07T20:00:00Z" },
            { localId: "m1", kind: "test.task", title: "soon", dueAt: "2026-12-07T13:00:00Z" },
          ],
        }),
      }, owner: meta });
    registry.addTaskSource({ source: { id: "test.automation", label: "Test title",
        kinds: [{ id: "test.task", label: "Task" }], readForPrincipal: async () => ({ accessible: false, tasks: [] }) }, owner: meta });
    registry.addTaskSource({ source: {
        id: "test.incident", label: "Test title",
        kinds: [{ id: "test.task", label: "Task" }],
        readForPrincipal: async () => {
          throw new Error("x");
        },
      }, owner: meta });
    const out = await service.getMyTasks({ principal: admin });
    expect(out.tasks.map((t) => t.id)).toEqual(["test.maintenance:m1", "test.maintenance:m2"]);
    expect(out.checkedSources).toEqual(["test.maintenance", "triage.follow-ups"]);
    expect(out.inaccessibleSources).toEqual(["test.automation"]);
    expect(out.failedSources).toEqual(["test.incident"]);
  });
});

describe("getMyTasks follow-ups", () => {
  it("lists the systems the caller acknowledged or snoozed, in scope, and nobody else's", async () => {
    const { service, store } = setup();
    await store.upsertAck({
      systemId: "s1",
      userId: "admin",
      userName: "Admin",
      fingerprint: "f",
      note: null,
      at: NOW,
    });
    await store.upsertAck({
      systemId: "s2",
      userId: "someone-else",
      userName: "Else",
      fingerprint: "f",
      note: null,
      at: NOW,
    });
    await store.upsertSnooze({
      userId: "admin",
      systemId: "s3",
      until: new Date("2026-12-07T14:00:00Z"),
      fingerprint: "f",
    });
    const out = await service.getMyTasks({ principal: admin });
    expect(out.tasks.map((t) => [t.id, t.kind, t.title])).toEqual([
      ["triage.follow-ups:follow-up:s3", "triage.follow-up", "Follow up on name-s3"],
      ["triage.follow-ups:follow-up:s1", "triage.follow-up", "Follow up on name-s1"],
    ]);
    expect(out.tasks[0].dueAt).toBe("2026-12-07T14:00:00.000Z");
    expect(out.checkedSources).toContain("triage.follow-ups");
  });

  it("respects the requested scope and skips non-user principals", async () => {
    const { service, store, registry } = setup();
    registry.addScope({ provider: testScope({ scope: "test.starred", resolveSystemIds: async () => resolution(["s1"]) }), owner: meta });
    for (const systemId of ["s1", "s2"]) {
      await store.upsertAck({
        systemId,
        userId: "admin",
        userName: "Admin",
        fingerprint: "f",
        note: null,
        at: NOW,
      });
    }
    const starred = await service.getMyTasks({ principal: admin, scope: "test.starred" });
    expect(starred.tasks.map((t) => t.systemId)).toEqual(["s1"]);
    const service2 = await service.getMyTasks({
      principal: { type: "service", pluginId: "x" } as AuthUser,
    });
    expect(service2.tasks).toEqual([]);
  });
});

describe("registry", () => {
  it("rejects duplicate sources, scopes and directories", () => {
    const registry = createTriageRegistry();
    const source: TriageIssueSource = { id: "test.x", label: "Test title", kinds: [testKind("test.other")], accessRule: hcRule, readAll: async () => [] };
    registry.addSource({ source: source, owner: meta });
    expect(() => registry.addSource({ source: source, owner: meta })).toThrow(/Duplicate triage\.issueSource "test.x"/);
    expect(() => registry.addSource({ source: source, owner: testPluginMetadata({ pluginId: "rival" }) })).toThrow(/test.*rival/);
    registry.addScope({ provider: testScope({ scope: "test.teams", resolveSystemIds: async () => resolution([]), defaultCandidate: true }), owner: meta });
    expect(() =>
      registry.addScope({ provider: testScope({ scope: "test.teams", resolveSystemIds: async () => resolution([]), defaultCandidate: true }), owner: meta }),
    ).toThrow();
    registry.setDirectory({ directory: { describeSystems: async () => [] }, owner: meta });
    expect(() => registry.setDirectory({ directory: { describeSystems: async () => [] }, owner: meta })).toThrow();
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

describe("createDebouncedEmitter flushPending", () => {
  it("emits a waiting change broadcast once, and is a no-op when nothing is pending", () => {
    const emit = mock((_payload: { systemIds?: string[] }) => {});
    const emitter = createDebouncedEmitter({ emit, delayMs: 10_000 });
    emitter.flushPending();
    expect(emit).not.toHaveBeenCalled();

    emitter.schedule({ systemIds: ["a"] });
    emitter.flushPending();
    emitter.flushPending();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toEqual({ systemIds: ["a"] });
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

describe("housekeeping of shared state", () => {
  const fingerprint = "test.healthcheck:error";

  it("sweepStaleState drops expired snoozes and acks of recovered or escalated systems", async () => {
    const { service, store } = setup({
      // s1 keeps its error, s2 recovered (no draft), s3 escalated past its ack.
      hcDrafts: [
        { systemId: "s1", dedupeKey: "c1", severity: "error", title: "down" },
        { systemId: "s3", dedupeKey: "c1", severity: "critical", title: "worse" },
      ],
    });
    const at = NOW.toISOString();
    for (const [systemId, fp] of [
      ["s1", fingerprint],
      ["s2", fingerprint],
      ["s3", "test.healthcheck:warn"],
    ] as const) {
      store.acks.set(systemId, {
        byUserId: "u",
        byName: "Ada",
        at,
        note: null,
        fingerprint: fp,
      });
    }
    store.snoozes.set(
      "u1",
      new Map([
        ["s1", { until: new Date(NOW.getTime() - 1000).toISOString(), fingerprint }],
        ["s2", { until: new Date(NOW.getTime() + 60_000).toISOString(), fingerprint }],
      ]),
    );

    const swept = await service.sweepStaleState();

    expect(swept).toEqual({ snoozes: 1, acks: 2 });
    expect([...store.acks.keys()]).toEqual(["s1"]);
    expect([...(store.snoozes.get("u1")?.keys() ?? [])]).toEqual(["s2"]);
  });

  it("sweepStaleState leaves acks alone while a source could not be read", async () => {
    const { service, store } = setup({
      incidentRead: async () => {
        throw new Error("db down");
      },
      hcDrafts: [],
    });
    store.acks.set("s2", {
      byUserId: "u",
      byName: "Ada",
      at: NOW.toISOString(),
      note: null,
      fingerprint,
    });
    expect(await service.sweepStaleState()).toEqual({ snoozes: 0, acks: 0 });
    expect(store.acks.has("s2")).toBe(true);
  });

  it("forgetSystem removes the ack and everyone's snooze, and signals clients", async () => {
    const { service, store, emitted } = setup();
    store.acks.set("s1", {
      byUserId: "u",
      byName: "Ada",
      at: NOW.toISOString(),
      note: null,
      fingerprint,
    });
    store.snoozes.set("u1", new Map([["s1", { until: NOW.toISOString(), fingerprint }]]));
    store.snoozes.set("u2", new Map([["s1", { until: NOW.toISOString(), fingerprint }]]));

    await service.forgetSystem({ systemId: "s1" });

    expect(store.acks.has("s1")).toBe(false);
    expect(store.snoozes.get("u1")?.has("s1")).toBe(false);
    expect(store.snoozes.get("u2")?.has("s1")).toBe(false);
    expect(emitted).toEqual([{ systemIds: ["s1"] }]);
  });
});

describe("TriageService wall-link picker and narrowed wall", () => {
  const caller: AuthUser = { type: "user", id: "m", accessRules: [], teamIds: [] };
  const readable = ["s1", "s2", "s3"];
  const names: Record<string, string> = { s1: "Billing", s2: "Checkout", s3: "Billing worker" };

  it("pages through readable systems by name with the directory's own search", async () => {
    const searchSystemNames = mock(
      async ({ systemIds, query }: { systemIds: string[]; query: string }) => {
        const systems = systemIds
          .map((id) => ({ id, name: names[id] }))
          .filter((s) => s.name.toLowerCase().includes(query.toLowerCase()));
        return { systems: systems.slice(0, 1), total: systems.length };
      },
    );
    const { service } = setup({
      directoryExtras: {
        listReadableSystemIds: async () => readable,
        searchSystemNames,
      },
    });
    const page = await service.searchWallLinkSystems({ principal: caller, query: "bill" });
    expect(page).toEqual({
      systems: [{ id: "s1", name: "Billing" }],
      total: 2,
      hasMore: true,
    });
    expect(searchSystemNames).toHaveBeenCalledWith({
      systemIds: readable,
      query: "bill",
      limit: 25,
      offset: 0,
    });
  });

  it("falls back to paging in memory when the directory cannot search", async () => {
    const { service } = setup({
      directoryExtras: {
        listReadableSystemIds: async () => readable,
        describeSystems: async ({ systemIds }) =>
          systemIds.map((id) => ({ id, name: names[id], href: null, ownerTeam: null })),
      },
    });
    const page = await service.searchWallLinkSystems({ principal: caller, limit: 2 });
    expect(page.systems.map((s) => s.name)).toEqual(["Billing", "Billing worker"]);
    expect(page.total).toBe(3);
    expect(page.hasMore).toBe(true);
  });

  it("offers nothing when the caller can read no system or the directory cannot tell", async () => {
    const none = setup({ directoryExtras: { listReadableSystemIds: async () => [] } });
    expect((await none.service.searchWallLinkSystems({ principal: caller })).total).toBe(0);
    const unknown = setup({ directoryExtras: { listReadableSystemIds: async () => null } });
    expect(await unknown.service.searchWallLinkSystems({ principal: caller })).toEqual({
      systems: [],
      total: 0,
      hasMore: false,
    });
  });

  it("the trusted wall shows only systems inside the creator's restriction", async () => {
    const { service } = setup();
    const wall = await service.getTrustedWall({
      title: "Lobby",
      scope: { kind: "systems", systemIds: ["s1", "s2"] },
      environmentId: null,
      restrictSystemIds: new Set(["s2"]),
    });
    expect(wall.tiles.map((t) => t.name)).toEqual(["name-s2"]);
  });
});

describe("getMyTasks environment and recovery", () => {
  it("narrows the sources' systems to those in the selected environment", async () => {
    const seen: Array<string[] | null> = [];
    const { service, registry } = setup({
      directoryExtras: {
        listSystemIdsInEnvironment: async () => ["s1", "s3"],
      },
    });
    registry.addScope({ provider: testScope({ scope: "test.starred", resolveSystemIds: async () => resolution(["s1", "s2"]) }), owner: meta });
    registry.addTaskSource({ source: {
        id: "test.probe", label: "Test title",
        kinds: [{ id: "test.task", label: "Task" }],
        readForPrincipal: async ({ systemIds, environmentId }) => {
          seen.push(systemIds);
          expect(environmentId).toBe("prod");
          return { accessible: true, tasks: [] };
        },
      }, owner: meta });
    await service.getMyTasks({ principal: admin, scope: "test.starred", environmentId: "prod" });
    await service.getMyTasks({ principal: admin, scope: "all", environmentId: "prod" });
    expect(seen[0]).toEqual(["s1"]);
    expect(seen[1]?.toSorted()).toEqual(["s1", "s3"]);
  });

  it("clears an acknowledgement as soon as its source reports the recovery", async () => {
    const drafts: TriageIssueDraft[] = [
      { systemId: "s1", dedupeKey: "c1", severity: "error", title: "down" },
    ];
    const { service, store, emitted } = setup({ hcDrafts: drafts });
    await service.acknowledge({
      userId: "admin",
      userName: "Admin",
      systemId: "s1",
      note: null,
    });
    expect(store.acks.has("s1")).toBe(true);
    // Still failing: a change signal keeps the acknowledgement.
    await service.notifyChanged({ sourceId: "test.healthcheck", systemIds: ["s1"] });
    expect(store.acks.has("s1")).toBe(true);
    // Recovered: the next change signal clears it without waiting for the sweep.
    drafts.splice(0);
    emitted.length = 0;
    await service.notifyChanged({ sourceId: "test.healthcheck", systemIds: ["s1"] });
    expect(store.acks.has("s1")).toBe(false);
    const tasks = await service.getMyTasks({ principal: admin });
    expect(tasks.tasks.filter((t) => t.kind === "follow_up")).toEqual([]);
  });

  it("keeps acknowledgements when a source could not be read", async () => {
    const { service, store } = setup({
      hcDrafts: [],
      incidentRead: async () => {
        throw new Error("down");
      },
    });
    await store.upsertAck({
      systemId: "s1",
      userId: "admin",
      userName: "Admin",
      fingerprint: "x",
      note: null,
      at: NOW,
    });
    await service.notifyChanged({ sourceId: "test.healthcheck", systemIds: ["s1"] });
    expect(store.acks.has("s1")).toBe(true);
  });
});

describe("TriageService.getIssues for an anonymous visitor (guest principal)", () => {
  const guestWithRules = (accessRules: string[]) =>
    createGuestPrincipal({ accessRules: ["triage.issues.read", ...accessRules] });
  /** s1 is public, s2 is team-private (hidden from guests). */
  const publicOnly = {
    listReadableSystemIds: async ({ principal }: { principal: AuthUser }) =>
      principal.type === "user" &&
      (principal.accessRules ?? []).includes("catalog.system.read")
        ? ["s1"]
        : [],
  };

  it("a guest whose role holds the issues sources sees current issues of public systems only", async () => {
    const { service } = setup({
      directoryExtras: publicOnly,
      hcDrafts: [
        {
          systemId: "s1",
          dedupeKey: "c1",
          severity: "error",
          title: "Check failing",
          detail: "connection refused to 10.0.0.5",
        },
        { systemId: "s2", dedupeKey: "c1", severity: "warn", title: "Private" },
      ],
    });
    const out = await service.getIssues({
      principal: guestWithRules([
        "healthcheck.status.read",
        "catalog.system.read",
      ]),
      input: {},
    });
    expect(out.groups.map((g) => g.systemId)).toEqual(["s1"]);
    // Guest scope is always "all", never a personal scope.
    expect(out.scope).toBe("all");
    expect(out.availableScopes.map((o) => o.id)).toEqual(["all"]);
    // Sources the Anonymous role lacks are reported as not checked.
    expect(out.checkedSources).toEqual(["test.healthcheck"]);
    expect(out.inaccessibleSources).toEqual(["test.incident"]);
    // No free-text detail for guests.
    expect(out.groups[0].issues[0].detail).toBeUndefined();
  });

  it("hides acknowledgements, responders, owner teams and snoozes from a guest", async () => {
    const { service, store, registry } = setup({
      directoryExtras: {
        ...publicOnly,
        describeSystems: async ({ systemIds }) =>
          systemIds.map((id) => ({
            id,
            name: `name-${id}`,
            href: `/s/${id}`,
            ownerTeam: { id: "t1", name: "Payments" },
          })),
      },
    });
    await service.acknowledge({
      userId: "admin",
      userName: "Admin",
      systemId: "s1",
      note: "on it",
    });
    expect(store.acks.has("s1")).toBe(true);
    registry.addResponderProvider({
      provider: {
        respondersOf: async ({ systemIds }) =>
          new Map(
            systemIds.map((id) => [id, [{ userId: "u-ada", name: "Ada" }]]),
          ),
      },
      owner: meta,
    });
    const rules = ["healthcheck.status.read", "catalog.system.read"];
    const guestOut = await service.getIssues({
      principal: guestWithRules(rules),
      input: {},
    });
    expect(guestOut.groups[0].acknowledgement).toBeNull();
    expect(guestOut.groups[0].ownerTeam).toBeNull();
    expect(guestOut.groups[0].responder).toBeNull();
    // The signed-in view still shows who acknowledged.
    const adminOut = await service.getIssues({
      principal: { ...admin, accessRules: [...(admin.accessRules ?? []), ...rules] },
      input: {},
    });
    expect(adminOut.groups[0].acknowledgement?.byName).toBe("Admin");
    expect(adminOut.groups[0].ownerTeam).toEqual({ id: "t1", name: "Payments" });
    expect(adminOut.groups[0].responder?.name).toBe("Ada");
  });

  it("an Anonymous role without the issues sources gets nothing, and an unknown scope falls back to all", async () => {
    const { service } = setup({ directoryExtras: publicOnly });
    const out = await service.getIssues({
      principal: guestWithRules([]),
      input: { scope: "test.starred" },
    });
    expect(out.groups).toEqual([]);
    expect(out.checkedSources).toEqual([]);
    expect(out.inaccessibleSources).toEqual(["test.healthcheck", "test.incident"]);
    expect(out.scope).toBe("all");
  });

  it("fails closed when no directory can tell which systems are public", async () => {
    const { service } = setup({
      directoryExtras: { listReadableSystemIds: undefined },
    });
    const out = await service.getIssues({
      principal: guestWithRules(["healthcheck.status.read"]),
      input: {},
    });
    expect(out.groups).toEqual([]);
  });

  it("the guest count equals the guest issue list", async () => {
    const { service } = setup({ directoryExtras: publicOnly });
    const principal = guestWithRules([
      "healthcheck.status.read",
      "catalog.system.read",
    ]);
    const count = await service.getIssueCount({ principal });
    const list = await service.getIssues({ principal, input: {} });
    expect(count.total).toBe(list.totals.systems);
    expect(count.scope).toBe("all");
  });
});

/**
 * Behavioral drift guard of the handler-enforced half of `triage.getMyTasks`
 * and `triage.getWall` (`.claude/rules/rlac.md`): the same per-principal
 * system gate as `getIssues` (`issueScopeSystemIds`). The contract's
 * `parentRecord` on `catalog.system` enforces it on the keyed record.
 */
describe("getMyTasks and getWall: team-scoped personal triage", () => {
  const taskSource = {
    id: "test.maintenance",
    label: "Maintenance tasks",
    kinds: [{ id: "test.task", label: "Task" }] as const,
    readForPrincipal: async () => ({
      accessible: true,
      tasks: [
        { localId: "m1", kind: "test.task" as const, title: "on s1", systemId: "s1" },
        { localId: "m2", kind: "test.task" as const, title: "on s2", systemId: "s2" },
        { localId: "m3", kind: "test.task" as const, title: "no system" },
      ],
    }),
  };

  async function seedFollowUps({
    store,
    userId,
  }: {
    store: ReturnType<typeof memoryStore>;
    userId: string;
  }) {
    for (const systemId of ["s1", "s2"]) {
      await store.upsertSnooze({
        userId,
        systemId,
        until: new Date("2026-12-07T14:00:00Z"),
        fingerprint: "f",
      });
    }
  }

  it("a global issues-rule holder gets every task and follow-up", async () => {
    const { service, registry, store } = setup();
    registry.addTaskSource({ source: taskSource, owner: meta });
    await seedFollowUps({ store, userId: "admin" });
    const out = await service.getMyTasks({ principal: admin });
    expect(out.tasks.map((t) => t.id).toSorted()).toEqual([
      "test.maintenance:m1",
      "test.maintenance:m2",
      "test.maintenance:m3",
      "triage.follow-ups:follow-up:s1",
      "triage.follow-ups:follow-up:s2",
    ]);
    expect(out.systemTaskCounts).toEqual({ s1: 2, s2: 2 });
  });

  it("a team-grant holder without the rule gets only the tasks and follow-ups of granted systems", async () => {
    const { service, registry, store } = setup({ grants: ["s2"] });
    registry.addTaskSource({ source: taskSource, owner: meta });
    await seedFollowUps({ store, userId: "member" });
    const out = await service.getMyTasks({ principal: teamUser });
    expect(out.tasks.map((t) => t.id).toSorted()).toEqual([
      "test.maintenance:m2",
      "test.maintenance:m3",
      "triage.follow-ups:follow-up:s2",
    ]);
    expect(out.systemTaskCounts).toEqual({ s2: 2 });
    expect(out.checkedSources).toContain("triage.follow-ups");
  });

  it("a caller with neither the rule nor a grant gets no system task (the contract refuses it first)", async () => {
    const { service, registry, store } = setup();
    registry.addTaskSource({ source: taskSource, owner: meta });
    await seedFollowUps({ store, userId: "member" });
    const out = await service.getMyTasks({ principal: teamUser });
    expect(out.tasks.map((t) => t.id)).toEqual(["test.maintenance:m3"]);
    expect(out.systemTaskCounts).toEqual({});
  });

  it("a service principal reads every system task and has no follow-ups", async () => {
    const { service, registry } = setup();
    registry.addTaskSource({ source: taskSource, owner: meta });
    const out = await service.getMyTasks({
      principal: { type: "service", pluginId: "x" } as AuthUser,
    });
    expect(out.tasks.map((t) => t.id).toSorted()).toEqual([
      "test.maintenance:m1",
      "test.maintenance:m2",
      "test.maintenance:m3",
    ]);
  });

  it("the signed-in wall shows a team-grant holder only its granted systems, keyed for the contract", async () => {
    const { service } = setup({
      grants: ["s1"],
      directoryExtras: { listReadableSystemIds: async () => ["s1", "s2"] },
    });
    const wall = await service.getWall({ principal: teamUser, input: {} });
    expect(wall.tiles.map((tile) => tile.key)).toEqual(["s1"]);
    expect(wall.systemStatuses).toEqual({ s1: "down" });

    const global = await service.getWall({ principal: admin, input: {} });
    expect(global.tiles.map((tile) => tile.key).toSorted()).toEqual(["s1", "s2"]);
    expect(Object.keys(global.systemStatuses).toSorted()).toEqual(["s1", "s2"]);
  });
});

describe("a fresh acknowledgement and cached source data", () => {
  it("is not deleted by a reader whose data is older than it", async () => {
    // The source really reads a copy: the cached list does not change.
    const drafts: TriageIssueDraft[] = [];
    const { service, store, cache } = setup({ hcDrafts: drafts });
    await cache.read({
      sourceId: "test.healthcheck",
      ttlMs: 60_000,
      load: async () => [],
    });
    await service.getIssues({ principal: admin, input: {} });
    // Somebody acknowledges a problem the cached data does not know yet.
    await store.upsertAck({ systemId: "s1", userId: "admin", userName: "Ada", fingerprint: "test.healthcheck:error", note: null, at: NOW });
    await service.getIssues({ principal: admin, input: {} });
    expect(store.acks.has("s1")).toBe(true);
  });
});
