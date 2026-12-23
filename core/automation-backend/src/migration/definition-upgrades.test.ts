import { describe, expect, it, mock } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";

import { reconcileAutomation } from "../gitops-kinds";
import {
  createRecordingAutomationStore,
  createTestWrites,
  permissiveRegistries,
} from "../automation-writes.test-fakes";
import {
  applyDefinitionUpgrades,
  DEFINITION_UPGRADES,
  runDefinitionUpgradeMigration,
} from "./definition-upgrades";

type Definition = Record<string, unknown>;

/** Fake db for the boot migration: one select, captured updates. */
function bootDb(rows: Array<{ id: string; definition: Definition; managedBy?: string }>) {
  const written: Definition[] = [];
  const tx = {
    update: () => ({
      set: (input: { definition: Definition }) => {
        written.push(input.definition);
        return { where: () => Promise.resolve() };
      },
    }),
  };
  const db = {
    select: () => ({
      from: () =>
        Promise.resolve(
          rows.map((row) => ({
            id: row.id,
            name: `automation ${row.id}`,
            managedBy: row.managedBy ?? null,
            definition: row.definition,
          })),
        ),
    }),
    transaction: async (run: (t: typeof tx) => Promise<unknown>) => run(tx),
  };
  return { db, written };
}

/** A GitOps reconcile that creates the row through the shared write path. */
async function reconcile(spec: Definition) {
  const store = createRecordingAutomationStore();
  const warnings: string[] = [];
  const { entityId } = await reconcileAutomation({
    writes: createTestWrites({
      automationStore: store,
      registries: permissiveRegistries({
        produces: { "maintenance.clear_system": "maintenance.cleared_windows" },
      }),
    }),
    entity: { metadata: { name: "from-repo", title: "From repo" }, spec: spec as never },
    logger: { info: () => {} },
    addWarning: (message) => warnings.push(message),
  });
  const stored = store.rows.get(entityId)?.definition as unknown as Definition;
  return { stored, warnings };
}

describe("boot upgrade validation", () => {
  it("leaves a row whose upgraded definition does not validate unchanged and says why", async () => {
    const before = DEFINITION_UPGRADES[0]?.example.before ?? {};
    const { db, written } = bootDb([{ id: "a", definition: { ...before, name: 42 } }]);
    const messages: string[] = [];
    const result = await runDefinitionUpgradeMigration({
      db: db as never,
      logger: { info: (message: string) => messages.push(message) },
      emitHook: async () => {},
    });
    expect(result.migrated).toBe(0);
    expect(written).toEqual([]);
    expect(messages.join("\n")).toContain("does not validate");
  });
});

describe("definition upgrade registry", () => {
  it("has unique ids and at least one upgrade", () => {
    const ids = DEFINITION_UPGRADES.map((upgrade) => upgrade.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const upgrade of DEFINITION_UPGRADES) {
    describe(upgrade.id, () => {
      it("turns its example into the expected shape and is idempotent", () => {
        const first = upgrade.upgrade(upgrade.example.before);
        expect(first.changes).toBeGreaterThan(0);
        expect(first.definition).toEqual(upgrade.example.after);
        expect(upgrade.upgrade(first.definition).changes).toBe(0);
      });

      it("is applied by the boot migration", async () => {
        const { db, written } = bootDb([{ id: "a", definition: upgrade.example.before }]);
        const result = await runDefinitionUpgradeMigration({
          db: db as never,
          logger: { info: () => {} },
          emitHook: async () => {},
        });
        expect(result.migrated).toBe(1);
        expect(written[0]).toEqual(
          AutomationDefinitionSchema.parse({
            ...upgrade.example.after,
            // A file's automation is named by its metadata.
            name: "From repo",
          }) as unknown as Definition,
        );
      });

      it("is applied by the GitOps reconcile, with a warning to update the repository", async () => {
        const { stored, warnings } = await reconcile(upgrade.example.before);
        expect(stored).toEqual(
          AutomationDefinitionSchema.parse({
            ...upgrade.example.after,
            // A file's automation is named by its metadata.
            name: "From repo",
          }) as unknown as Definition,
        );
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain('"From repo (from-repo)"');
        expect(warnings[0]).toContain(upgrade.repositoryHint);
      });
    });
  }

  it("the reconcile path runs EVERY registered upgrade on one spec", async () => {
    // One spec that needs every upgrade at once: merge the examples.
    const combined: Definition = {
      name: "All upgrades",
      triggers: DEFINITION_UPGRADES.flatMap(
        (upgrade) => (upgrade.example.before.triggers as unknown[]) ?? [],
      ),
      actions: DEFINITION_UPGRADES.flatMap(
        (upgrade) => (upgrade.example.before.actions as unknown[]) ?? [],
      ),
    };
    const expected = applyDefinitionUpgrades(combined);
    expect(expected.applied.map((entry) => entry.id)).toEqual(
      DEFINITION_UPGRADES.map((upgrade) => upgrade.id),
    );
    const { stored, warnings } = await reconcile(combined);
    expect(stored).toEqual(
      AutomationDefinitionSchema.parse({ ...expected.definition, name: "From repo" }) as unknown as Definition,
    );
    for (const upgrade of DEFINITION_UPGRADES) {
      expect(warnings[0]).toContain(upgrade.repositoryHint);
    }
  });

  it("leaves a current spec alone and warns about nothing", async () => {
    const current = DEFINITION_UPGRADES.at(-1)?.example.after ?? {};
    const { warnings } = await reconcile(current);
    expect(warnings).toEqual([]);
    const { db, written } = bootDb([{ id: "a", definition: current }]);
    await runDefinitionUpgradeMigration({ db: db as never, logger: { info: () => {} }, emitHook: async () => {} });
    expect(written).toEqual([]);
  });
});

describe("guard: definitions are only rewritten through the registry", () => {
  // A boot migration that rewrites stored definitions on its own would not
  // run on GitOps import, so a stale repository file would put the old shape
  // back on the next sync. Every definition rewrite is a DefinitionUpgrade.
  it("no file under migration/ updates the automations table except definition-upgrades.ts", () => {
    const dir = import.meta.dir;
    const offenders = readdirSync(dir)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .filter((file) => file !== "definition-upgrades.ts")
      .filter((file) => {
        const source = readFileSync(path.join(dir, file), "utf8");
        return /\.update\(\s*(?:schema\.)?automations\b/.test(source);
      });
    expect(offenders).toEqual([]);
  });
});
