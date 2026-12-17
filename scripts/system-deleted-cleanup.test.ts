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
 * - `handled`: the plugin source contains the given marker. The markers are the
 *   three delivery mechanisms: the `catalog-system` entity tombstone
 *   (`CATALOG_SYSTEM_ENTITY_KIND` + `onEntityChanged`), the catalog-contributed
 *   subscriptions of platform plugins (`provideSystemDeletions`, triage's
 *   `onSystemDeleted`);
 * - `exempt`: a reason a stale id is harmless or cannot be handled there;
 * - `gap`: a KNOWN missing cleanup. Listed so it cannot be forgotten; the test
 *   fails the moment the handler lands so the entry gets moved to `handled`.
 */

const ROOT = join(import.meta.dir, "..");

type Marker = "CATALOG_SYSTEM_ENTITY_KIND" | "provideSystemDeletions" | "onSystemDeleted";

type Entry =
  | { kind: "handled"; marker: Marker; file: string }
  | { kind: "exempt"; reason: string }
  | { kind: "gap"; reason: string };

const PLUGINS: Record<string, Entry> = {
  "core/catalog-backend": {
    kind: "exempt",
    reason: "Owner of the systems: its own tables cascade and it emits the tombstone.",
  },
  "core/incident-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/index.ts" },
  "core/maintenance-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/index.ts" },
  "core/dependency-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/index.ts" },
  "core/slo-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/index.ts" },
  "core/healthcheck-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/index.ts" },
  "core/dashboards-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/index.ts" },
  "core/logstream-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/index.ts" },
  "core/metricstream-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/index.ts" },
  "core/tracestream-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/index.ts" },
  "core/anomaly-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/plugin.ts" },
  "core/problems-backend": { kind: "handled", marker: "provideSystemDeletions", file: "src/index.ts" },
  "core/triage-backend": { kind: "handled", marker: "onSystemDeleted", file: "src/index.ts" },
  "core/ai-backend": { kind: "handled", marker: "provideSystemDeletions", file: "src/index.ts" },
  "core/status-page-backend": { kind: "handled", marker: "provideSystemDeletions", file: "src/index.ts" },
  "plugins/backstage-backend": { kind: "handled", marker: "CATALOG_SYSTEM_ENTITY_KIND", file: "src/index.ts" },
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

  test("no classified plugin has gone stale (no system column any more)", async () => {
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
        if (readFileSync(join(ROOT, file), "utf8").includes("CATALOG_SYSTEM_ENTITY_KIND")) {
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
});
