/**
 * Integration test (real Postgres): what visitors can really open, before and
 * after each choice, after further starts, after a plugin is added and across
 * the upgrade. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeEach, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { defineAccessRule, defineCapabilities, testPluginMetadata } from "@checkstack/common";
import { ANONYMOUS_ROLE_ID, GUEST_ACCESS_PRESETS } from "@checkstack/auth-common";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { seedSystemRoles, syncAccessRulesToDb } from "./access-rule-sync";
import { createNoopAuthCache } from "./auth-cache";
import { RoleMembershipStore } from "./role-membership-store";
import { loadEffectiveRoleRules } from "./role-rules";
import { ROLE_MODEL_CONVERSION_KEY } from "./role-conversion";
import { runRoleModelConversion } from "./role-conversion-runner";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const JournalSchema = z
  .object({ entries: z.array(z.object({ tag: z.string() }).passthrough()) })
  .passthrough();

/** A copy of the migrations folder holding only the chain before `tag`. */
function migrationsBefore({ tag }: { tag: string }): string {
  const dir = mkdtempSync(join(tmpdir(), "auth-migrations-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  const journalPath = join(dir, "meta", "_journal.json");
  const journal = JournalSchema.parse(JSON.parse(readFileSync(journalPath, "utf8")));
  const end = journal.entries.findIndex((entry) => entry.tag === tag);
  if (end === -1) throw new Error(`no migration ${tag}`);
  writeFileSync(
    journalPath,
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, end) }),
  );
  return dir;
}

const rule = ({ pluginId, resource, isPublic }: { pluginId: string; resource: string; isPublic?: boolean }) =>
  defineAccessRule({
    plugin: { pluginId },
    label: resource,
    labelPlural: resource,
    resource,
    level: "read",
    description: resource,
    ...(isPublic ? { isPublic } : {}),
  });
const capabilities = ({
  pluginId,
  key,
  resource,
  requires,
}: {
  pluginId: string;
  key: string;
  resource: string;
  requires?: string[];
}) =>
  Object.values(
    defineCapabilities({
      plugin: testPluginMetadata({ pluginId }),
      capabilities: {
        [key]: {
          title: key,
          description: key,
          level: "view",
          rules: [rule({ pluginId, resource })],
          publicSafe: true,
          ...(requires ? { requires } : {}),
        },
      },
    }),
  );
/** The real ids of what is public by default, and the systems a dashboard needs. */
const registry = [
  ...capabilities({ pluginId: "catalog", key: "viewSystems", resource: "system" }),
  ...capabilities({ pluginId: "statuspage", key: "viewPublished", resource: "published" }),
  ...capabilities({
    pluginId: "dashboards",
    key: "viewPublished",
    resource: "published",
    requires: ["catalog.viewSystems"],
  }),
  ...capabilities({ pluginId: "triage", key: "viewWalls", resource: "wall" }),
];
const DEFAULTS = ["dashboards.published.read", "statuspage.published.read", "triage.wall.read"];
const SYSTEMS_RULE = { id: "catalog.system.read", description: "Systems" };
const ACCESS_RULES = [
  SYSTEMS_RULE,
  ...DEFAULTS.map((id) => ({ id, description: id, isPublic: true })),
];
const NEW_PLUGIN = { id: "guestbook.entry.read", description: "Entries", isPublic: true };

const logger = { debug: () => {}, info: () => {}, error: () => {} };

describe.skipIf(!isIntegrationEnabled())("what visitors can open (real Postgres)", () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterAll(async () => {
    for (const cleanup of cleanups.toReversed()) await cleanup();
  });

  let testDb: TestDb<typeof schema>;
  const start = ({ accessRules = ACCESS_RULES }: { accessRules?: { id: string; description?: string; isPublic?: boolean }[] } = {}) =>
    syncAccessRulesToDb({
      database: testDb.db,
      logger,
      accessRules,
      getCapabilities: () => registry,
    });
  const open = async () =>
    (
      (
        await loadEffectiveRoleRules({
          runner: testDb.db,
          roleIds: [ANONYMOUS_ROLE_ID],
          registry,
        })
      ).get(ANONYMOUS_ROLE_ID) ?? []
    ).toSorted();
  const choose = ({ added, extraRules }: { added: readonly string[]; extraRules: readonly string[] }) =>
    new RoleMembershipStore(testDb.db, createNoopAuthCache()).updateRole({
      roleId: ANONYMOUS_ROLE_ID,
      definition: {
        basePreset: "none",
        addedCapabilityIds: added,
        removedCapabilityIds: [],
        extraRuleIds: extraRules,
      },
    });

  describe("on a fresh instance", () => {
    beforeEach(async () => {
      await testDb?.dispose();
      testDb = await withTestDb({ schema, migrationsFolder });
      await seedSystemRoles({ database: testDb.db, logger });
      await start();
    });
    afterAll(() => testDb.dispose());

    it("opens the public defaults, once", async () => {
      expect(await open()).toEqual(DEFAULTS);
      await start();
      expect(await open()).toEqual(DEFAULTS);
    });

    it("closes everything with Nothing, for good", async () => {
      await choose({ added: [], extraRules: [] });
      expect(await open()).toEqual([]);
      await start();
      await start({ accessRules: [...ACCESS_RULES, NEW_PLUGIN] });
      await start({ accessRules: [NEW_PLUGIN] });
      expect(await open()).toEqual([]);
    });

    it("stays closed when a plugin is removed and installed again", async () => {
      await choose({ added: [], extraRules: [] });
      await start({ accessRules: [SYSTEMS_RULE] });
      await start();
      expect(await open()).toEqual([]);
    });

    for (const preset of GUEST_ACCESS_PRESETS) {
      it(`opens exactly what "${preset.title}" says, also after a start and a new plugin`, async () => {
        const known = new Set(registry.map((capability) => capability.id));
        const chosen = preset.capabilityIds.filter((id) => known.has(id));
        await choose({ added: chosen, extraRules: preset.extraRules });
        const after = await open();
        expect(after).toEqual(expect.arrayContaining(DEFAULTS));
        // Published pages alone never show the systems behind a dashboard.
        expect(after.includes("catalog.system.read")).toBe(preset.id !== "published-pages-only");
        await start({ accessRules: [...ACCESS_RULES, NEW_PLUGIN] });
        expect(await open()).toEqual(after);
      });
    }

    it("keeps one default when only that one was chosen", async () => {
      await choose({ added: ["statuspage.viewPublished"], extraRules: [] });
      await start();
      expect(await open()).toEqual(["statuspage.published.read"]);
    });

    it("opens the default of a plugin installed later at once while nobody chose", async () => {
      await start({ accessRules: [NEW_PLUGIN] });
      const now = await open();
      expect(now).toEqual([...DEFAULTS, NEW_PLUGIN.id].toSorted());
      await start({ accessRules: [...ACCESS_RULES, NEW_PLUGIN] });
      expect(await open()).toEqual(now);
    });

    it("keeps what a role was given of a plugin that is not loaded at a start", async () => {
      await start({ accessRules: [...ACCESS_RULES, NEW_PLUGIN] });
      await choose({ added: [], extraRules: [NEW_PLUGIN.id] });
      await start();
      await start({ accessRules: [...ACCESS_RULES, NEW_PLUGIN] });
      expect(await open()).toEqual([NEW_PLUGIN.id]);
    });

    it("lets the administrator win who saves while a pod starts", async () => {
      await Promise.all([choose({ added: [], extraRules: [] }), start(), start()]);
      expect(await open()).toEqual([]);
    });
  });

  describe("across the upgrade", () => {
    /** A database before migration `tag`, seeded, then upgraded and started twice. */
    const upgrade = async ({ tag, seed }: { tag: string; seed: string[] }) => {
      const partial = migrationsBefore({ tag });
      cleanups.push(() => rmSync(partial, { recursive: true, force: true }));
      const before = await withTestDb({ schema, migrationsFolder: partial });
      for (const statement of seed) await before.pool.query(statement);
      await before.pool.end();
      const upgraded = await withTestDb({ schema, migrationsFolder, schemaName: before.schema });
      cleanups.push(() => upgraded.dispose());
      testDb = upgraded;
      const boot = async () => {
        await seedSystemRoles({ database: testDb.db, logger });
        await runRoleModelConversion({
          store: new RoleMembershipStore(testDb.db, createNoopAuthCache()),
          registry: { capabilities: registry, accessRules: ACCESS_RULES },
          logger,
        });
        await start();
      };
      await boot();
      const first = await open();
      await boot();
      expect(await open()).toEqual(first);
      return first;
    };
    const role = `INSERT INTO "role" (id, name, is_system) VALUES ('anonymous', 'Anonymous', true)`;
    const rules = (ids: string[]) =>
      `INSERT INTO "access_rule" (id) VALUES ${ids.map((id) => `('${id}')`).join(", ")}`;
    const grants = (ids: string[]) =>
      `INSERT INTO "role_access_rule" (role_id, access_rule_id) VALUES ${ids.map((id) => `('anonymous', '${id}')`).join(", ")}`;
    const removed = (id: string) =>
      `INSERT INTO "disabled_public_default_access_rule" (access_rule_id, disabled_at) VALUES ('${id}', now())`;
    /** A release candidate already converted its roles. */
    const converted = `INSERT INTO "access_model_migration" (key, applied_at) VALUES ('${ROLE_MODEL_CONVERSION_KEY}', now())`;
    const OLD_PAGES = ["dashboards.published.read", "statuspage.published.read"];
    const RC = "0026_chubby_donald_blake";
    const V0149 = "0016_revoke_anonymous_defaults";

    it("0.149.0 with its defaults keeps published pages open", async () => {
      expect(await upgrade({ tag: V0149, seed: [role, rules(OLD_PAGES), grants(OLD_PAGES)] })).toEqual(DEFAULTS);
    });

    it("0.149.0 with a removed default never opens it again", async () => {
      expect(
        await upgrade({
          tag: V0149,
          seed: [role, rules(OLD_PAGES), grants([OLD_PAGES[1]!]), removed(OLD_PAGES[0]!)],
        }),
      ).toEqual(["statuspage.published.read"]);
      const { rows } = await testDb.pool.query(
        `SELECT access_chosen_at IS NOT NULL AS chosen FROM "role" WHERE id = 'anonymous'`,
      );
      expect(rows).toEqual([{ chosen: true }]);
    });

    it("a release candidate keeps its defaults, and a removed one stays removed", async () => {
      const seed = [role, converted, rules(DEFAULTS), grants(DEFAULTS)];
      expect(await upgrade({ tag: RC, seed })).toEqual(DEFAULTS);
      expect(
        await upgrade({ tag: RC, seed: [role, converted, rules(DEFAULTS), grants([DEFAULTS[1]!]), removed(DEFAULTS[0]!)] }),
      ).toEqual([DEFAULTS[1]!]);
    });

    it("a release candidate with a chosen permission keeps exactly that and the defaults", async () => {
      expect(
        await upgrade({
          tag: RC,
          seed: [
            role,
            converted,
            rules(DEFAULTS),
            grants(DEFAULTS),
            `INSERT INTO "role_capability" (role_id, capability_id) VALUES ('anonymous', 'catalog.viewSystems')`,
          ],
        }),
      ).toEqual(["catalog.system.read", ...DEFAULTS].toSorted());
    });

    it("an administrator who had closed everything keeps it closed", async () => {
      expect(
        await upgrade({ tag: RC, seed: [role, converted, rules(DEFAULTS), ...DEFAULTS.map((id) => removed(id))] }),
      ).toEqual([]);
    });
  });
});
