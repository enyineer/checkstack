import { describe, it, expect } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import { defineAccessRule, defineCapabilities, testPluginMetadata } from "@checkstack/common";
import { syncAccessRulesToDb } from "./access-rule-sync";
import type { AuthCache } from "./auth-cache";
import * as schema from "./schema";

/**
 * These lock in the SHARED-cache invalidation the fullSync path must perform when
 * a public-default change actually mutates the anonymous role's grants (a later
 * pod's boot / a redeploy runs fullSync against a cache the cluster already
 * warmed). The DB is a sequential mock driven by the function's deterministic
 * query order; we assert only on the invalidation calls, not the SQL.
 */

/** Records which invalidation methods the sync calls. */
function makeRecordingAuthCache() {
  const calls: string[] = [];
  const authCache: AuthCache = {
    resolveUserRoles: ({ loadRoles }) => loadRoles(),
    resolveTeamReadableIds: ({ loadIds }) => loadIds(),
    invalidateTeamReadable: async () => {},
    markSessionsRevoked: async () => {},
    isSessionRevoked: async () => false,
    resolveRoleAccessRules: ({ nonAdminRoleIds, loadMisses }) =>
      nonAdminRoleIds.length === 0
        ? Promise.resolve(new Map())
        : loadMisses(nonAdminRoleIds),
    invalidateUserRoles: async () => {
      calls.push("invalidateUserRoles");
    },
    invalidateRoleAccessRules: async () => {
      calls.push("invalidateRoleAccessRules");
    },
    invalidateAnonymousAccessRules: async () => {
      calls.push("invalidateAnonymousAccessRules");
    },
  resolvePrivateObjectIds: ({ loadIds }) => loadIds(),
    invalidatePrivateObjectIds: async () => {},
  };
  return { authCache, calls };
}

/**
 * A chainable mock DB whose SELECTs resolve, in call order, from `selectResults`;
 * inserts/updates/deletes are no-op awaitables (and `.onConflictDoNothing()` is
 * supported). The function's query order for a fullSync of a single public rule:
 *   1. all accessRule (orphans; the rules themselves are upserted)
 *   2. the anonymous role row, locked: has an administrator chosen?
 *   3. disabledPublicDefaultAccessRule
 *   4-6. the anonymous role's definition: role row, role_capability rows,
 *        role_access_rule rows (issued in parallel, in that order)
 */
function createSeqMockDb(selectResults: unknown[][]): SafeDatabase<typeof schema> {
  let i = 0;
  const makeSelectChain = () => {
    const chain: Record<string, unknown> = {};
    chain.from = () => chain;
    chain.where = () => chain;
    chain.innerJoin = () => chain;
    chain.for = () => chain;
    chain.limit = () => chain;
    // eslint-disable-next-line unicorn/no-thenable
    chain.then = (resolve: (value: unknown) => void) =>
      resolve(selectResults[i++] ?? []);
    return chain;
  };
  const db: Record<string, unknown> = {
    select: () => makeSelectChain(),
    insert: () => ({
      values: () => ({
        onConflictDoNothing: async () => undefined,
        onConflictDoUpdate: async () => undefined,
        // eslint-disable-next-line unicorn/no-thenable
        then: (resolve: (value: unknown) => void) => resolve(undefined),
      }),
    }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
    delete: () => ({ where: async () => undefined }),
  };
  db.transaction = (run: (tx: unknown) => Promise<unknown>) => run(db);
  return db as unknown as SafeDatabase<typeof schema>;
}

/** The anonymous role as the sync locks it, before any administrator chose. */
const NOT_CHOSEN = [{ accessChosenAt: null }];

const silentLogger = { debug: () => {} };

const pubRead = defineAccessRule({ plugin: { pluginId: "x" }, label: "Pub", labelPlural: "Pubs", resource: "pub", level: "read", description: "Public read" });
const pubCapabilities = defineCapabilities({
  plugin: testPluginMetadata({ pluginId: "x" }),
  capabilities: {
    viewPublic: {
      title: "View public",
      description: "See public things.",
      level: "view",
      rules: [pubRead],
      publicSafe: true,
    },
  },
});

describe("syncAccessRulesToDb fullSync cache invalidation", () => {
  it("invalidates the anonymous entry when a new public default is granted", async () => {
    // New rule (not in DB), no orphans, anonymous holds nothing yet.
    const db = createSeqMockDb([
      [{ id: "x.pub.read" }], // 1. all accessRule -> no orphans
      NOT_CHOSEN, // 2.
      [], // 3. disabledPublicDefaultAccessRule
      [{ id: "anonymous", basePreset: "none" }], // 4. anonymous role row
      [], // 5. its capabilities
      [], // 6. its raw rules -> lacks the rule (will insert -> changed)
    ]);
    const { authCache, calls } = makeRecordingAuthCache();

    await syncAccessRulesToDb({
      database: db,
      logger: silentLogger,
      accessRules: [{ id: "x.pub.read", isPublic: true }],
      fullSync: true,
      authCache,
    });

    // Anonymous grant changed -> its role entry and the anonymous entry evicted.
    expect(calls).toEqual([
      "invalidateRoleAccessRules",
      "invalidateAnonymousAccessRules",
    ]);
  });

  it("evicts nothing on an idempotent fullSync (everything already granted)", async () => {
    const db = createSeqMockDb([
      [{ id: "x.pub.read" }], // 1. all accessRule -> no orphans
      NOT_CHOSEN, // 2.
      [], // 3. disabledPublicDefaultAccessRule
      [{ id: "anonymous", basePreset: "none" }], // 4. anonymous role row
      [], // 5. its capabilities
      [{ roleId: "anonymous", accessRuleId: "x.pub.read" }], // 6. already has it
    ]);
    const { authCache, calls } = makeRecordingAuthCache();

    await syncAccessRulesToDb({
      database: db,
      logger: silentLogger,
      accessRules: [{ id: "x.pub.read", isPublic: true }],
      fullSync: true,
      authCache,
    });

    expect(calls).toEqual([]);
  });

  it("does not grant a public default the Anonymous role already holds through a capability", async () => {
    const db = createSeqMockDb([
      [{ id: "x.pub.read" }],
      NOT_CHOSEN,
      [],
      [{ id: "anonymous", basePreset: "none" }],
      [{ roleId: "anonymous", capabilityId: "x.viewPublic", effect: "add" }],
      [], // no raw rule: the capability grants it
    ]);
    const { authCache, calls } = makeRecordingAuthCache();

    await syncAccessRulesToDb({
      database: db,
      logger: silentLogger,
      accessRules: [{ id: "x.pub.read", isPublic: true }],
      fullSync: true,
      authCache,
      getCapabilities: () => Object.values(pubCapabilities),
    });

    expect(calls).toEqual([]);
  });

  it.each([
    ["an administrator chose", [{ accessChosenAt: new Date() }], []],
    ["a pod of an older release recorded a removed default", NOT_CHOSEN, [{ id: "x.other.read" }]],
  ])("opens nothing once %s", async (_, role, removedDefaults) => {
    const db = createSeqMockDb([[{ id: "x.pub.read" }], role, removedDefaults, [], [], []]);
    const { authCache, calls } = makeRecordingAuthCache();
    await syncAccessRulesToDb({
      database: db,
      logger: silentLogger,
      accessRules: [{ id: "x.pub.read", isPublic: true }],
      fullSync: true,
      authCache,
    });
    expect(calls).toEqual([]);
  });

  it("does not throw when no authCache is provided", async () => {
    const db = createSeqMockDb([[{ id: "x.pub.read" }], NOT_CHOSEN, [], [], [], []]);
    await syncAccessRulesToDb({
      database: db,
      logger: silentLogger,
      accessRules: [{ id: "x.pub.read", isPublic: true }],
      fullSync: true,
    });
    // No assertion needed: reaching here without throwing is the check.
    expect(true).toBe(true);
  });
});
