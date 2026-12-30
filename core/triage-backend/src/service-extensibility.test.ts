import { describe, expect, it, mock } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { defineAccessRule, testPluginMetadata } from "@checkstack/common";
import type { TriageIssueDraft } from "@checkstack/triage-common";
import type { TriageAckStore } from "./ack-store";
import type { StoredAck, StoredSnooze } from "./aggregate";
import { createTriageRegistry } from "./registry";
import { createTriageService, type TriageSourceCache } from "./service";
import { resolution, testKind, testScope } from "./kinds.test-utils";

const meta = testPluginMetadata({ pluginId: "test" });
const rule = defineAccessRule({ plugin: testPluginMetadata({ pluginId: "healthcheck" }), label: "Status", labelPlural: "Statuses", resource: "status", level: "read", description: "s" });
const admin: AuthUser = {
  type: "user",
  id: "admin",
  accessRules: ["triage.issues.read", "healthcheck.status.read"],
};

const cache: TriageSourceCache = {
  read: async ({ load }) => load(),
  evict: async () => {},
};

function memoryStore(): TriageAckStore & { acks: Map<string, StoredAck> } {
  const acks = new Map<string, StoredAck>();
  return {
    acks,
    listAcks: async () => new Map(acks),
    upsertAck: async ({
      systemId,
      userId,
      userName,
      fingerprint,
      note,
      at,
    }) => {
      const ack = {
        byUserId: userId,
        byName: userName,
        at: at.toISOString(),
        note,
        fingerprint,
      };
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
    listSnoozes: async () => new Map<string, StoredSnooze>(),
    upsertSnooze: async () => {},
    deleteSnooze: async () => {},
    deleteExpiredSnoozes: async () => {},
    deleteForUser: async () => {},
    deleteForSystem: async () => {},
    deleteStaleSnoozes: async () => 0,
  };
}

function setup() {
  const registry = createTriageRegistry();
  const store = memoryStore();
  const draft: TriageIssueDraft = {
    systemId: "s1",
    dedupeKey: "k",
    severity: "error",
    title: "x",
  };
  const readAll = mock(async () => [draft]);
  const readForSystems = mock(
    async ({ systemIds }: { systemIds: readonly string[] }) =>
      systemIds.includes("s1") ? [draft] : [],
  );
  registry.addSource({
    source: {
      id: "test.issues", label: "Test title",
      kinds: [testKind("test.check")],
      accessRule: rule,
      readAll,
      readForSystems,
    },
    owner: meta,
  });
  registry.setDirectory({
    directory: {
      describeSystems: async ({ systemIds }) =>
        systemIds.map((id) => ({ id, name: id, href: null, ownerTeam: null })),
      countReadableSystems: async () => 5,
    },
    owner: meta,
  });
  const service = createTriageService({
    registry,
    cache,
    store,
    resolver: { accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) => (hasGlobalAccess ? systemIds : []) },
    emitChanged: () => {},
    logger: { warn: () => {} },
    now: () => new Date("2026-12-07T12:00:00Z"),
  });
  return { registry, service, store, readAll, readForSystems };
}

describe("narrow reads", () => {
  it("acknowledging reads only the acknowledged system when the source can", async () => {
    const { service, store, readAll, readForSystems } = setup();
    await service.acknowledge({
      userId: "admin",
      userName: "A",
      systemId: "s1",
      note: null,
    });
    expect(readForSystems).toHaveBeenCalledWith({ systemIds: ["s1"] });
    expect(readAll).not.toHaveBeenCalled();
    expect(store.acks.get("s1")?.fingerprint).toBe("test.issues:error");
  });
});

describe("scopes", () => {
  it("resolves a retired alias to the qualified scope and reports its words", async () => {
    const { service, registry } = setup();
    registry.addScope({
      provider: {
        ...testScope({
          scope: "test.teams",
          resolveSystemIds: async () => resolution(["s1"]),
        }),
        label: "My teams",
        summary: "Showing systems owned by your teams",
        aliases: ["teams"],
      },
      owner: meta,
    });
    const out = await service.getIssues({
      principal: admin,
      input: { scope: "teams" },
    });
    expect(out.scope).toBe("test.teams");
    expect(out.scopeInfo).toMatchObject({
      id: "test.teams",
      label: "My teams",
      summary: "Showing systems owned by your teams",
    });
    expect(out.groups.map((g) => g.systemId)).toEqual(["s1"]);
  });

  it("treats a resolution of kind all as every system, and skips a default candidate with no systems", async () => {
    const { service, registry } = setup();
    registry.addScope({
      provider: testScope({
        scope: "test.empty",
        defaultCandidate: true,
        resolveSystemIds: async () => resolution([]),
      }),
      owner: meta,
    });
    registry.addScope({
      provider: testScope({
        scope: "test.everything",
        resolveSystemIds: async () => ({ kind: "all" }),
      }),
      owner: meta,
    });
    const fallback = await service.getIssues({ principal: admin, input: {} });
    expect(fallback.scope).toBe("all");
    const everything = await service.getIssues({
      principal: admin,
      input: { scope: "test.everything" },
    });
    expect(everything.groups.map((g) => g.systemId)).toEqual(["s1"]);
  });
});

describe("responders from several providers", () => {
  it("merges by provider order, drops a repeated user and counts the rest as others", async () => {
    const { service, registry } = setup();
    registry.addResponderProvider({
      provider: {
        order: 50,
        respondersOf: async () =>
          new Map([["s1", [{ userId: "grace", name: "Grace" }]]]),
      },
      owner: meta,
    });
    registry.addResponderProvider({
      provider: {
        order: 10,
        respondersOf: async () =>
          new Map([
            [
              "s1",
              [
                { userId: "ada", name: "Ada", others: 1 },
                { userId: "grace", name: "Grace" },
                { userId: "linus", name: "Linus" },
              ],
            ],
          ]),
      },
      owner: meta,
    });
    const out = await service.getIssues({ principal: admin, input: {} });
    // ada leads (order 10); grace is named once; linus and the provider's own
    // "1 other" count: 1 (own) + grace + linus = 3.
    expect(out.groups[0]?.responder).toEqual({
      userId: "ada",
      name: "Ada",
      others: 3,
    });
  });
});

describe("task kinds", () => {
  it("fills the card words from the declared kind and drops an undeclared kind", async () => {
    const { service, registry } = setup();
    const warn = mock((_: string) => {});
    registry.addTaskSource({
      source: {
        id: "test.tasks", label: "Test title",
        kinds: [
          {
            id: "test.soon",
            label: "Soon",
            actionLabel: "Open it",
            order: 1,
            dueNoun: "Window",
          },
        ],
        readForPrincipal: async () => ({
          accessible: true,
          tasks: [
            { localId: "a", kind: "test.soon", title: "ok" },
            { localId: "b", kind: "test.nope", title: "dropped" },
          ],
        }),
      },
      owner: meta,
    });
    const svc = createTriageService({
      registry,
      cache,
      store: memoryStore(),
      resolver: { accessibleSystemIds: async ({ systemIds, hasGlobalAccess }) => (hasGlobalAccess ? systemIds : []) },
      emitChanged: () => {},
      logger: { warn },
    });
    const out = await svc.getMyTasks({ principal: admin });
    expect(out.tasks).toHaveLength(1);
    expect(out.tasks[0]).toMatchObject({
      kind: "test.soon",
      kindLabel: "Soon",
      actionLabel: "Open it",
      rank: 1,
      dueNoun: "Window",
    });
    expect(
      warn.mock.calls.some(([m]) => m.includes("undeclared kind test.nope")),
    ).toBe(true);
    void service;
  });
});
