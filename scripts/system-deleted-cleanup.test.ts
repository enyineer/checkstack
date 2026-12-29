import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: every plugin that persists catalog system ids reacts to the system
 * being deleted, or says in writing why it does not.
 *
 * System ids are bare text everywhere (a plugin cannot take a foreign key into
 * the catalog's Postgres schema), so deleting a system cascades into nothing on
 * its own. Maintenance windows kept pointing at deleted systems until this
 * guard existed (found by live-testing the Backstage scaffolder actions).
 *
 * A plugin is discovered by a `*system_id(s)` column in its `schema*.ts`. Each
 * one must be listed here as either:
 *
 * - `handled`: the plugin source contains the given marker. Both markers are the
 *   same durable event, recorded in the transaction of the delete:
 *   `coreHooks.resourceDeleted`, or `onCatalogResourceDeleted` around it. The
 *   tombstone of the `catalog-system` entity is no way to clean up: it is sent
 *   after the transaction and lost with the process. The five old ad-hoc seams (`provideSystemDeletions`,
 *   `onSystemDeleted`) no longer exist; `scripts/problems-contract.test.ts`
 *   and the seam-ban test below keep them gone;
 * - `exempt`: a reason a stale id is harmless or cannot be handled there;
 * - `gap`: a KNOWN missing cleanup. Listed so it cannot be forgotten; the test
 *   fails the moment the handler lands so the entry gets moved to `handled`.
 */

const ROOT = join(import.meta.dir, "..");

type Marker = "onCatalogResourceDeleted" | "coreHooks.resourceDeleted";

type Entry =
  | { kind: "handled"; marker: Marker; file: string }
  | { kind: "exempt"; reason: string }
  | { kind: "gap"; reason: string };

const PLUGINS: Record<string, Entry> = {
  "core/catalog-backend": {
    kind: "exempt",
    reason: "Owner of the systems: its own tables cascade and it emits the tombstone.",
  },
  "core/automation-backend": {
    kind: "exempt",
    reason: "A run records what it was about. It is history, read by system only, and run retention deletes it.",
  },
  "core/incident-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
  "core/maintenance-backend": { kind: "handled", marker: "coreHooks.resourceDeleted", file: "src/index.ts" },
  "core/dependency-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
  "core/slo-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
  "core/healthcheck-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
  "core/dashboards-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
  "core/logstream-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
  "core/metricstream-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
  "core/tracestream-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
  "core/anomaly-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/plugin.ts" },
  "core/oncall-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
  "core/problems-backend": { kind: "handled", marker: "coreHooks.resourceDeleted", file: "src/index.ts" },
  "core/triage-backend": { kind: "handled", marker: "coreHooks.resourceDeleted", file: "src/index.ts" },
  "core/ai-backend": { kind: "handled", marker: "coreHooks.resourceDeleted", file: "src/index.ts" },
  "core/status-page-backend": { kind: "handled", marker: "coreHooks.resourceDeleted", file: "src/index.ts" },
  "plugins/backstage-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
  "plugins/healthcheck-push-backend": { kind: "handled", marker: "onCatalogResourceDeleted", file: "src/index.ts" },
};

const SYSTEM_ID_COLUMN = /"[a-z_]*system_?ids?"/;

async function discoverSystemReferencingPlugins(): Promise<string[]> {
  const found = new Set<string>();
  for (const pattern of ["core/*-backend/src/schema*.ts", "plugins/*-backend/src/schema*.ts"]) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      if (/\.test\.ts$/.test(file)) continue;
      if (SYSTEM_ID_COLUMN.test(readFileSync(join(ROOT, file), "utf8"))) {
        found.add(file.split("/src/")[0]!);
      }
    }
  }
  return [...found].toSorted();
}

function hasHandler({ plugin, entry }: { plugin: string; entry: Extract<Entry, { kind: "handled" }> }): boolean {
  const path = join(ROOT, plugin, entry.file);
  if (!existsSync(path)) return false;
  return readFileSync(path, "utf8").includes(entry.marker);
}

describe("deleting a catalog system cleans up every plugin that stores its id", () => {
  test("every plugin with a system id column is classified", async () => {
    const discovered = await discoverSystemReferencingPlugins();
    const unclassified = discovered.filter((plugin) => !(plugin in PLUGINS));
    expect(unclassified).toEqual([]);
  });

  test("no classified plugin has gone stale (no system column anymore)", async () => {
    const discovered = new Set(await discoverSystemReferencingPlugins());
    const stale = Object.keys(PLUGINS).filter((plugin) => !discovered.has(plugin));
    expect(stale).toEqual([]);
  });

  test("every `handled` plugin still contains its system-deleted handler", () => {
    const missing = Object.entries(PLUGINS)
      .filter((pair): pair is [string, Extract<Entry, { kind: "handled" }>] => pair[1].kind === "handled")
      .filter(([plugin, entry]) => !hasHandler({ plugin, entry }))
      .map(([plugin, entry]) => `${plugin}/${entry.file} lacks ${entry.marker}`);
    expect(missing).toEqual([]);
  });

  test("a known gap is still a gap (move it to `handled` once fixed)", async () => {
    const fixed: string[] = [];
    for (const [plugin, entry] of Object.entries(PLUGINS)) {
      if (entry.kind !== "gap") continue;
      for await (const file of new Glob(`${plugin}/src/**/*.ts`).scan(ROOT)) {
        if (/\.test\.ts$/.test(file)) continue;
        if (/\b(onCatalogResourceDeleted|resourceDeleted)\b/.test(readFileSync(join(ROOT, file), "utf8"))) {
          fixed.push(plugin);
        }
      }
    }
    expect(fixed).toEqual([]);
  });

  test("every exemption and known gap carries a real reason", () => {
    const weak = Object.entries(PLUGINS)
      .filter(([, entry]) => entry.kind !== "handled")
      .filter(([, entry]) => (entry as { reason: string }).reason.trim().length < 40)
      .map(([plugin]) => plugin);
    expect(weak).toEqual([]);
  });

  test("no plugin cleans up on the entity tombstone, which a stopped process loses", async () => {
    const offenders: string[] = [];
    for (const pattern of ["core/*-backend/src/**/*.ts", "plugins/*-backend/src/**/*.ts"]) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(test|d)\.ts$/.test(file) || file.startsWith("core/catalog-backend/") || file.includes("/generated/")) continue;
        const source = readFileSync(join(ROOT, file), "utf8");
        if (/kind: CATALOG_(SYSTEM|GROUP)_ENTITY_KIND/.test(source) && source.includes("next !== null")) {
          offenders.push(file);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the five ad-hoc system-deletion seams no longer exist", async () => {
    const BANNED = /\b(provideSystemDeletions|addSystemDeletions|connectSystemDeletions|onSystemDeleted\?:)/;
    const offenders: string[] = [];
    for (const pattern of ["core/*/src/**/*.ts", "plugins/*/src/**/*.ts"]) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(test|d)\.ts$/.test(file) || file.includes("/generated/")) continue;
        if (BANNED.test(readFileSync(join(ROOT, file), "utf8"))) offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("catalog deletions are the generic durable core.resource.deleted hook, delivered once per cluster", () => {
    const hooks = readFileSync(join(ROOT, "core/backend-api/src/hooks.ts"), "utf8");
    expect(hooks).toMatch(/plugin: corePlugin,\s*id: "resource\.deleted"/);
    // The catalog owns no deletion hook of its own: one mechanism.
    expect(existsSync(join(ROOT, "core/catalog-backend-api/src/hooks.ts"))).toBe(false);
    // One emission per delete, from the single catalog write service.
    const emitter = readFileSync(join(ROOT, "core/catalog-backend/src/services/catalog-writes.ts"), "utf8");
    expect(emitter).toContain("emitResourceLifecycle(");
    expect(emitter).toContain("catalogResourceTypes.system");
    expect(emitter).toContain("catalogResourceTypes.group");
    expect(emitter).toContain("catalogResourceTypes.environment");
    expect(existsSync(join(ROOT, "core/catalog-backend/src/deletion-hooks.ts"))).toBe(false);
    // Platform consumers never name the owner; domain consumers filter on its
    // exported type constant.
    for (const platform of ["problems", "triage", "ai", "status-page"]) {
      const source = readFileSync(join(ROOT, `core/${platform}-backend/src/index.ts`), "utf8");
      expect(`${platform}: ${source.includes("@checkstack/catalog")}`).toBe(`${platform}: false`);
    }
    // Every consumer of the hook subscribes in work-queue mode (a write must run
    // once per cluster, not once per pod).
    for (const [plugin, entry] of Object.entries(PLUGINS)) {
      if (entry.kind !== "handled" || entry.marker !== "coreHooks.resourceDeleted") continue;
      const source = readFileSync(join(ROOT, plugin, entry.file), "utf8");
      expect(`${plugin}: ${source.includes('mode: "work-queue"')}`).toBe(`${plugin}: true`);
    }
  });
});
