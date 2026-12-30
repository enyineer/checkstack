import { describe, it, expect } from "bun:test";
import { defineCapabilities, defineAccessRule, testPluginMetadata } from "@checkstack/common";
import { enrichUser, resolveAllApplicationAccessRules } from "./user";
import { createNoopAuthCache } from "../auth-cache";
import * as schema from "../schema";
import { User } from "better-auth/types";

// The no-op auth cache always misses, so every `enrichUser` call below exercises
// the DB loaders in full. (The real distributed cache is covered separately in
// `auth-cache.test.ts`.)
const authCache = createNoopAuthCache();

// A tiny capability registry: `blog` has a view and an edit capability.
const blogRead = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Post", labelPlural: "Posts", resource: "post", level: "read", description: "Read posts" });
const blogManage = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Post", labelPlural: "Posts", resource: "post", level: "manage", description: "Manage posts" });
const blogCapabilities = defineCapabilities({
  plugin: testPluginMetadata({ pluginId: "blog" }),
  capabilities: {
    view: { title: "View posts", description: "See posts.", level: "view", rules: [blogRead] },
    edit: {
      title: "Edit posts",
      description: "Write posts.",
      level: "edit",
      rules: [blogManage],
      requires: ["view"],
    },
  },
});
const registry = Object.values(blogCapabilities);
const getCapabilities = () => registry;

interface MockData {
  /** `user_role` joined to `role`: the user's role ids. */
  userRoles?: { roleId: string }[];
  /** `role`: stored custom roles (id + base preset). */
  roleRows?: { id: string; basePreset: string }[];
  /** `role_capability` rows. */
  capabilities?: { roleId: string; capabilityId: string; effect: string }[];
  /** `role_access_rule` rows (raw rules). */
  accessRules?: { roleId: string; accessRuleId: string }[];
  teams?: { teamId: string }[];
  /** `application_role` rows (application principal paths). */
  applicationRoles?: { applicationId: string; roleId: string }[];
}

/**
 * Table-aware mock DB: every `select().from(table)` chain resolves the rows
 * registered for that table, whatever order the queries run in (the role reads
 * run in parallel).
 */
const createMockDb = (data: MockData) => {
  const rowsFor = (table: unknown): unknown[] => {
    if (table === schema.userRole) return data.userRoles ?? [];
    if (table === schema.role) return data.roleRows ?? [];
    if (table === schema.roleCapability) return data.capabilities ?? [];
    if (table === schema.roleAccessRule) return data.accessRules ?? [];
    if (table === schema.userTeam) return data.teams ?? [];
    if (table === schema.applicationRole) return data.applicationRoles ?? [];
    return [];
  };
  const mockDb = {
    select: () => {
      let table: unknown;
      const query: Record<string, unknown> = {
        from: (t: unknown) => {
          table = t;
          return query;
        },
        innerJoin: () => query,
        where: () => query,
        limit: () => query,
        // eslint-disable-next-line unicorn/no-thenable
        then: (resolve: (rows: unknown[]) => void) => resolve(rowsFor(table)),
      };
      return query;
    },
    transaction: (fn: (tx: unknown) => unknown) => fn(mockDb),
  };
  return mockDb;
};

type Db = Parameters<typeof enrichUser>[0]["db"];

describe("enrichUser", () => {
  const baseUser: User = {
    id: "user-1",
    email: "test@example.com",
    emailVerified: true,
    name: "Test User",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const enrich = async (data: MockData) => {
    const result = await enrichUser({
      user: baseUser,
      db: createMockDb(data) as unknown as Db,
      authCache,
      getCapabilities,
    });
    if (!result) throw new Error("expected a principal");
    return result;
  };

  it("should enrich user with admin role and wildcard access", async () => {
    const result = await enrich({
      userRoles: [{ roleId: "admin" }],
      teams: [{ teamId: "team-1" }],
    });

    expect(result.roles).toContain("admin");
    expect(result.accessRules).toContain("*");
    expect(result.teamIds).toEqual(["team-1"]);
  });

  it("puts only declared principal fields on the user, no stored auth columns", async () => {
    const result = await enrich({});
    expect(Object.keys(result).toSorted()).toEqual([
      "accessRules",
      "email",
      "id",
      "name",
      "roles",
      "teamIds",
      "type",
    ]);
  });

  it("resolves a preset role live from the capability registry", async () => {
    const result = await enrich({ userRoles: [{ roleId: "viewer" }] });

    // Viewer = every `view` capability; the edit capability's rule is absent.
    expect(result.accessRules).toEqual(["blog.post.read"]);
  });

  it("resolves the responder and editor presets cumulatively", async () => {
    const editor = await enrich({ userRoles: [{ roleId: "editor" }] });
    expect(editor.accessRules?.toSorted()).toEqual([
      "blog.post.manage",
      "blog.post.read",
    ]);
  });

  it("resolves a custom role from its capabilities plus extra rules", async () => {
    const result = await enrich({
      userRoles: [{ roleId: "ops" }],
      roleRows: [{ id: "ops", basePreset: "none" }],
      capabilities: [{ roleId: "ops", capabilityId: "blog.edit", effect: "add" }],
      accessRules: [{ roleId: "ops", accessRuleId: "other.thing.read" }],
    });

    // `blog.edit` requires `blog.view`, so both capabilities' rules apply.
    expect(result.accessRules?.toSorted()).toEqual([
      "blog.post.manage",
      "blog.post.read",
      "other.thing.read",
    ]);
  });

  it("applies base preset, added and removed capabilities", async () => {
    const result = await enrich({
      userRoles: [{ roleId: "ops" }],
      roleRows: [{ id: "ops", basePreset: "viewer" }],
      capabilities: [{ roleId: "ops", capabilityId: "blog.view", effect: "remove" }],
    });

    expect(result.accessRules).toEqual([]);
  });

  it("merges the rules of a user's multiple roles into a deduped union", async () => {
    const result = await enrich({
      userRoles: [{ roleId: "editor" }, { roleId: "ops" }],
      roleRows: [{ id: "ops", basePreset: "none" }],
      accessRules: [
        { roleId: "ops", accessRuleId: "blog.post.read" },
        { roleId: "ops", accessRuleId: "other.thing.read" },
      ],
      teams: [{ teamId: "team-1" }],
    });

    expect(result.roles).toEqual(["editor", "ops"]);
    expect(result.accessRules?.toSorted()).toEqual([
      "blog.post.manage",
      "blog.post.read",
      "other.thing.read",
    ]);
    expect(result.teamIds).toEqual(["team-1"]);
  });

  it("wildcards admin while still merging a co-assigned custom role's rules", async () => {
    const result = await enrich({
      userRoles: [{ roleId: "admin" }, { roleId: "ops" }],
      roleRows: [{ id: "ops", basePreset: "none" }],
      accessRules: [{ roleId: "ops", accessRuleId: "blog.edit" }],
    });

    expect(result.roles).toEqual(["admin", "ops"]);
    expect(result.accessRules).toEqual(["*", "blog.edit"]);
  });

  it("should handle user with no roles", async () => {
    const result = await enrich({ userRoles: [] });

    expect(result.roles).toEqual([]);
    expect(result.accessRules).toEqual([]);
    expect(result.teamIds).toEqual([]);
  });

  it("should include multiple team memberships", async () => {
    const result = await enrich({
      userRoles: [{ roleId: "admin" }],
      teams: [{ teamId: "team-1" }, { teamId: "team-2" }, { teamId: "team-3" }],
    });

    expect(result.teamIds).toEqual(["team-1", "team-2", "team-3"]);
  });
});

describe("resolveAllApplicationAccessRules", () => {
  type AppDb = Parameters<typeof resolveAllApplicationAccessRules>[0];
  const resolve = (data: MockData) =>
    resolveAllApplicationAccessRules(
      createMockDb(data) as unknown as AppDb,
      getCapabilities,
    );

  it("expands the built-in admin role to a wildcard", async () => {
    const result = await resolve({
      applicationRoles: [{ applicationId: "app-admin", roleId: "admin" }],
    });

    expect(result.get("app-admin")).toEqual(["*"]);
  });

  it("aggregates rules across an application's roles and unions duplicates", async () => {
    const result = await resolve({
      applicationRoles: [
        { applicationId: "app-1", roleId: "ops" },
        { applicationId: "app-1", roleId: "reviewer" },
      ],
      roleRows: [
        { id: "ops", basePreset: "none" },
        { id: "reviewer", basePreset: "none" },
      ],
      accessRules: [
        { roleId: "ops", accessRuleId: "blog.edit" },
        { roleId: "ops", accessRuleId: "blog.read" },
        { roleId: "reviewer", accessRuleId: "blog.read" },
      ],
    });

    expect(result.get("app-1")?.toSorted()).toEqual(["blog.edit", "blog.read"]);
  });

  it("resolves a preset role for an application", async () => {
    const result = await resolve({
      applicationRoles: [{ applicationId: "app-1", roleId: "viewer" }],
    });

    expect(result.get("app-1")).toEqual(["blog.post.read"]);
  });

  it("resolves multiple applications independently in a single pass", async () => {
    const result = await resolve({
      applicationRoles: [
        { applicationId: "app-1", roleId: "ops" },
        { applicationId: "app-2", roleId: "admin" },
      ],
      roleRows: [{ id: "ops", basePreset: "none" }],
      accessRules: [{ roleId: "ops", accessRuleId: "blog.edit" }],
    });

    expect(result.get("app-1")).toEqual(["blog.edit"]);
    expect(result.get("app-2")).toEqual(["*"]);
  });

  it("returns an empty map when no application has any role", async () => {
    const result = await resolve({ applicationRoles: [] });

    expect(result.size).toBe(0);
  });
});
