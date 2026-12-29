/**
 * Integration test (real Postgres) for the 1.0 access-model migration:
 * the rule-id rename SQL in `drizzle/0017_access_model_capabilities.sql` and the
 * one-time boot conversion (`runRoleModelConversion`) on top of it.
 *
 * Gated behind `CHECKSTACK_IT=1`; see `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { eq } from "drizzle-orm";
import { defineAccessRule, defineCapabilities, testPluginMetadata } from "@checkstack/common";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { SafeDatabase } from "@checkstack/backend-api";
import { isIntegrationEnabled } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { createNoopAuthCache } from "./auth-cache";
import { seedSystemRoles, syncAccessRulesToDb } from "./access-rule-sync";
import { RoleMembershipStore } from "./role-membership-store";
import { LEGACY_0X_DEFAULT_RULE_IDS } from "./legacy-default-rules";
import { loadRoleGrantRows } from "./role-rules";
import { ROLE_MODEL_CONVERSION_KEY, USERS_ROLE_REPAIR_KEY } from "./role-conversion";
import { runRoleModelConversion } from "./role-conversion-runner";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const postRead = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Post", labelPlural: "Posts", resource: "post", level: "read", description: "Read" });
const postManage = defineAccessRule({ plugin: { pluginId: "blog" }, label: "Post", labelPlural: "Posts", resource: "post", level: "manage", description: "Manage" });
const blog = defineCapabilities({
  plugin: testPluginMetadata({ pluginId: "blog" }),
  capabilities: {
    view: { title: "View", description: "d", level: "view", rules: [postRead] },
    edit: { title: "Edit", description: "d", level: "edit", rules: [postManage], requires: ["view"] },
  },
});
const registry = {
  capabilities: Object.values(blog),
  accessRules: [
    { id: "blog.post.read" },
    { id: "blog.post.manage" },
    { id: "other.thing.read" },
  ],
};

const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";
const SCHEMA = `it_access_model_${crypto.randomUUID().replaceAll("-", "")}`;

/** The pre-0017 shape of every table the migration and the conversion touch. */
const PRE_0017_DDL = [
  `CREATE TABLE "user" (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
     email_verified boolean NOT NULL, image text, created_at timestamp NOT NULL, updated_at timestamp NOT NULL)`,
  `CREATE TABLE "role" (id text PRIMARY KEY, name text NOT NULL, description text, is_system boolean DEFAULT false)`,
  `CREATE TABLE "access_rule" (id text PRIMARY KEY, description text)`,
  `CREATE TABLE "role_access_rule" (role_id text NOT NULL REFERENCES "role"(id),
     access_rule_id text NOT NULL REFERENCES "access_rule"(id), PRIMARY KEY (role_id, access_rule_id))`,
  `CREATE TABLE "user_role" (user_id text NOT NULL REFERENCES "user"(id),
     role_id text NOT NULL REFERENCES "role"(id), PRIMARY KEY (user_id, role_id))`,
  `CREATE TABLE "application_role" (application_id text NOT NULL,
     role_id text NOT NULL REFERENCES "role"(id), PRIMARY KEY (application_id, role_id))`,
  `CREATE TABLE "disabled_default_access_rule" (access_rule_id text PRIMARY KEY REFERENCES "access_rule"(id), disabled_at timestamp NOT NULL)`,
  `CREATE TABLE "disabled_public_default_access_rule" (access_rule_id text PRIMARY KEY REFERENCES "access_rule"(id), disabled_at timestamp NOT NULL)`,
];

/** Pods of an upgrade start at the same moment: none of them may fail. */
describe.skipIf(!isIntegrationEnabled())("several pods seed the roles at once (real Postgres)", () => {
  const raceSchema = `${SCHEMA}_race`;
  const logger = { debug: () => {}, info: () => {} };

  it("creates every system role and access rule exactly once", async () => {
    const admin = new Pool({ connectionString: PG_URL });
    await admin.query(`CREATE SCHEMA "${raceSchema}"`);
    const pool = new Pool({ connectionString: PG_URL, max: 8, options: `-c search_path=${raceSchema}` });
    try {
      for (const file of [...new Bun.Glob("*.sql").scanSync(migrationsFolder)].toSorted()) {
        const sql = readFileSync(resolve(migrationsFolder, file), "utf8").replaceAll('"public".', "");
        for (const statement of sql.split("--> statement-breakpoint")) {
          if (statement.trim() !== "") await pool.query(statement);
        }
      }
      const database = drizzle(pool, { schema }) as unknown as SafeDatabase<typeof schema>;
      const pods = [1, 2, 3, 4, 5, 6];
      await Promise.all(pods.map(() => seedSystemRoles({ database, logger })));
      const accessRules = [{ id: "blog.post.read", description: "Read", isPublic: true }];
      await Promise.all(
        pods.map(() => syncAccessRulesToDb({ database, logger, accessRules })),
      );
      const roles = await database.select().from(schema.role);
      expect(new Set(roles.map((role) => role.id)).size).toBe(roles.length);
      expect(roles.map((role) => role.id)).toContain("editor");
      const ruleIds = (await database.select().from(schema.accessRule)).map((rule) => rule.id);
      expect(ruleIds).toEqual(expect.arrayContaining(accessRules.map((rule) => rule.id)));

      // A pod of the old release registers somebody after "users" became Viewer.
      await pool.query(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
        VALUES ('late', 'Late', 'late@example.com', true, now(), now())`);
      await pool.query(`INSERT INTO "user_role" (user_id, role_id) VALUES ('late', 'users')`);
      const given = await database.select().from(schema.userRole);
      expect(given.map((row) => row.roleId)).toEqual(["viewer"]);
    } finally {
      await pool.end();
      await admin.query(`DROP SCHEMA "${raceSchema}" CASCADE`);
      await admin.end();
    }
  });
});

describe.skipIf(!isIntegrationEnabled())("access model migration (real Postgres)", () => {
  let admin: Pool;
  let pool: Pool;
  let db: SafeDatabase<typeof schema>;

  const rulesOf = async ({ roleId }: { roleId: string }): Promise<string[]> => {
    const { rules } = await loadRoleGrantRows({ runner: db, roleIds: [roleId] });
    return rules.map((row) => row.accessRuleId).toSorted();
  };
  /** What a pod of the old release reads: every row, whatever the new column says. */
  const oldPodRulesOf = async ({ roleId }: { roleId: string }): Promise<string[]> => {
    const rows = await db
      .select({ id: schema.roleAccessRule.accessRuleId })
      .from(schema.roleAccessRule)
      .where(eq(schema.roleAccessRule.roleId, roleId));
    return rows.map((row) => row.id).toSorted();
  };

  beforeAll(async () => {
    admin = new Pool({ connectionString: PG_URL });
    await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
    pool = new Pool({ connectionString: PG_URL, options: `-c search_path=${SCHEMA}` });
    for (const statement of PRE_0017_DDL) await pool.query(statement);
    db = drizzle(pool, { schema }) as unknown as SafeDatabase<typeof schema>;

    // Pre-1.0 data: legacy rule ids, a split-rule role, a Users role.
    await pool.query(`INSERT INTO "access_rule" (id) VALUES
      ('auth.roles.create.manage'), ('auth.roles.update.manage'), ('dependency.map.read'),
      ('blog.post.read'), ('blog.post.manage'), ('other.thing.read')`);
    await pool.query(`INSERT INTO "role" (id, name, is_system) VALUES
      ('ops', 'Ops', false), ('half', 'Half', false), ('users', 'Users', true), ('admin', 'Admin', true)`);
    await pool.query(`INSERT INTO "role_access_rule" (role_id, access_rule_id) VALUES
      ('ops', 'auth.roles.create.manage'), ('ops', 'auth.roles.update.manage'), ('ops', 'blog.post.read'),
      ('half', 'dependency.map.read'),
      ('users', 'blog.post.read'),
      ('admin', 'blog.post.manage')`);
    await pool.query(`INSERT INTO "disabled_default_access_rule" VALUES ('dependency.map.read', now())`);
    await pool.query(`INSERT INTO "user" VALUES ('u1', 'U', 'u1@example.com', true, null, now(), now())`);
    await pool.query(`INSERT INTO "user_role" VALUES ('u1', 'users')`);

    // The real migration file, statement by statement.
    const file = readFileSync(
      resolve(migrationsFolder, "0017_access_model_capabilities.sql"),
      "utf8",
    );
    // The plugin migration runner strips `"public".` references (see strip-public-schema).
    const superseded = readFileSync(
      resolve(migrationsFolder, "0024_dusty_shiver_man.sql"),
      "utf8",
    );
    const chosen = readFileSync(
      resolve(migrationsFolder, "0026_chubby_donald_blake.sql"),
      "utf8",
    );
    for (const statement of [file, superseded, chosen]
      .join("--> statement-breakpoint")
      .replaceAll('"public".', "")
      .split("--> statement-breakpoint")) {
      if (statement.trim() !== "") await pool.query(statement);
    }
  });

  afterAll(async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA "${SCHEMA}" CASCADE`);
    await admin.end();
  });

  it("renames and merges legacy rule ids in grants and markers", async () => {
    expect(await rulesOf({ roleId: "ops" })).toEqual(["auth.roles.manage", "blog.post.read"]);
    expect(await rulesOf({ roleId: "half" })).toEqual(["dependency.dependency.read"]);
    const markers = await db.select().from(schema.disabledDefaultAccessRule);
    expect(markers.map((m) => m.accessRuleId)).toEqual(["dependency.dependency.read"]);
    const legacy = await db
      .select()
      .from(schema.accessRule)
      .where(eq(schema.accessRule.id, "dependency.map.read"));
    expect(legacy).toEqual([]);
  });

  it("converts roles once: capabilities, users role replaced by Viewer, then no-op", async () => {
    await db.insert(schema.roleAccessRule).values([
      { roleId: "ops", accessRuleId: "blog.post.manage" },
      { roleId: "ops", accessRuleId: "other.thing.read" },
    ]);

    const store = new RoleMembershipStore(db, createNoopAuthCache());
    const logger = { info: () => {}, debug: () => {} };
    const first = await runRoleModelConversion({ store, registry, logger });
    expect(first?.usersRole.kind).toBe("replace-with-viewer");

    // `ops` held manage (which implies read): the edit capability, plus leftover raw rules.
    const capabilities = await db
      .select()
      .from(schema.roleCapability)
      .where(eq(schema.roleCapability.roleId, "ops"));
    expect(capabilities.map((c) => c.capabilityId)).toEqual(["blog.edit"]);
    expect(await rulesOf({ roleId: "ops" })).toEqual(["auth.roles.manage", "other.thing.read"]);
    expect(await rulesOf({ roleId: "admin" })).toEqual([]);

    // The users role is gone; its member moved to Viewer.
    const members = await db.select().from(schema.userRole).where(eq(schema.userRole.userId, "u1"));
    expect(members.map((m) => m.roleId)).toEqual(["viewer"]);
    expect(await db.select().from(schema.role).where(eq(schema.role.id, "users"))).toEqual([]);

    // A pod of the old release that still runs keeps everybody's access.
    expect(await oldPodRulesOf({ roleId: "ops" })).toEqual([
      "auth.roles.manage", "blog.post.manage", "blog.post.read", "other.thing.read",
    ]);
    expect(await oldPodRulesOf({ roleId: "viewer" })).toEqual(["blog.post.read"]);
    expect(await oldPodRulesOf({ roleId: "admin" })).toEqual(["blog.post.manage"]);
    expect(await rulesOf({ roleId: "viewer" })).toEqual([]);

    // Second run: the marker makes it a no-op.
    const second = await runRoleModelConversion({ store, registry, logger });
    expect(second).toBeUndefined();
    const markers = await db.select().from(schema.accessModelMigration);
    // The conversion and the repair of the candidates' untouched Users role.
    expect(markers).toHaveLength(2);

    // u1 is older than the conversion, so this instance once ran 0.x. One whose
    // people all came later was installed on 1.0 or a candidate.
    const origin = () => store.hasPeopleFromBefore({ markerKey: ROLE_MODEL_CONVERSION_KEY });
    expect(await origin()).toBe(true);
    await db.update(schema.user).set({ createdAt: new Date(Date.now() + 86_400_000) });
    expect(await origin()).toBe(false);

    // A later start deletes what only the old pods needed.
    await db.update(schema.accessModelMigration).set({ appliedAt: new Date(Date.now() - 2 * 86_400_000) });
    await runRoleModelConversion({ store, registry, logger });
    expect(await oldPodRulesOf({ roleId: "viewer" })).toEqual([]);
    expect(await oldPodRulesOf({ roleId: "ops" })).toEqual(["auth.roles.manage", "other.thing.read"]);
  });

  it("moves an untouched Users role a release candidate kept, and leaves a changed one", async () => {
    const store = new RoleMembershipStore(db, createNoopAuthCache());
    const logger = { info: () => {}, debug: () => {} };
    const defaults = LEGACY_0X_DEFAULT_RULE_IDS.filter((id) => id !== "catalog.view.read");
    const withDefaults = {
      capabilities: registry.capabilities,
      accessRules: [...registry.accessRules, ...defaults.map((id) => ({ id }))],
    };
    // As rc.18 left it: a custom role holding exactly the old defaults.
    const seedUsersRole = async ({ extra }: { extra: string[] }) => {
      const rules = [...defaults, ...extra];
      await db.insert(schema.role).values({ id: "users", name: "Users", isSystem: false });
      await db.insert(schema.accessRule).values(rules.map((id) => ({ id }))).onConflictDoNothing();
      await db.insert(schema.roleAccessRule).values(
        rules.map((accessRuleId) => ({ roleId: "users", accessRuleId })),
      );
      await db.delete(schema.disabledDefaultAccessRule);
      await db
        .delete(schema.accessModelMigration)
        .where(eq(schema.accessModelMigration.key, USERS_ROLE_REPAIR_KEY));
    };

    await seedUsersRole({ extra: ["other.thing.read"] });
    await runRoleModelConversion({ store, registry: withDefaults, logger });
    expect(await rulesOf({ roleId: "users" })).toContain("other.thing.read");
    await db.delete(schema.roleAccessRule).where(eq(schema.roleAccessRule.roleId, "users"));
    await db.delete(schema.role).where(eq(schema.role.id, "users"));

    await seedUsersRole({ extra: [] });
    await db.delete(schema.userRole).where(eq(schema.userRole.userId, "u1"));
    await db.insert(schema.userRole).values({ userId: "u1", roleId: "users" });
    await runRoleModelConversion({ store, registry: withDefaults, logger });
    expect(await db.select().from(schema.role).where(eq(schema.role.id, "users"))).toEqual([]);
    const members = await db.select().from(schema.userRole).where(eq(schema.userRole.userId, "u1"));
    expect(members.map((m) => m.roleId)).toEqual(["viewer"]);
  });

  it("serializes concurrent conversions: exactly one pod applies", async () => {
    await db.delete(schema.accessModelMigration);
    const store = new RoleMembershipStore(db, createNoopAuthCache());
    const logger = { info: () => {}, debug: () => {} };
    const results = await Promise.all([
      runRoleModelConversion({ store, registry, logger }),
      runRoleModelConversion({ store, registry, logger }),
    ]);
    expect(results.filter((plan) => plan !== undefined)).toHaveLength(1);
  });
});
