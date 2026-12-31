/**
 * Dumps every access rule id and resource type exported by the `*-common`
 * `access.ts` modules. Stored rule ids and team-grant resource types are
 * persisted in databases, so they must never change by accident: the test in
 * `access-registry.test.ts` compares this output with the committed snapshot.
 *
 * Regenerate (only for a deliberate, migrated change):
 * `bun run scripts/access-registry-snapshot.ts`.
 */
import { Glob } from "bun";

const ACCESS_GLOBS = [
  "core/*-common/src/access.ts",
  "plugins/*-common/src/access.ts",
];

type Loaded = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRule(value: Record<string, unknown>): value is {
  id: string;
  pluginId: string;
  resource: string;
  level: string;
} {
  return (
    typeof value["id"] === "string" &&
    typeof value["pluginId"] === "string" &&
    typeof value["resource"] === "string" &&
    typeof value["level"] === "string"
  );
}

export interface AccessRegistrySnapshot {
  ruleIds: string[];
  resourceTypes: string[];
}

export async function loadAccessModules(): Promise<Loaded[]> {
  const files: string[] = [];
  for (const pattern of ACCESS_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) files.push(file);
  }
  files.sort();
  const modules: Loaded[] = [];
  for (const file of files) {
    modules.push((await import(`../${file}`)) as Loaded);
  }
  return modules;
}

export function snapshotAccessRegistry({
  modules,
}: {
  modules: readonly Loaded[];
}): AccessRegistrySnapshot {
  const ruleIds = new Set<string>();
  const resourceTypes = new Set<string>();
  const seen = new Set<unknown>();
  const walk = (value: unknown): void => {
    if (!isRecord(value) || seen.has(value)) return;
    seen.add(value);
    if (isRule(value)) {
      ruleIds.add(`${value.pluginId}.${value.id}`);
      return;
    }
    // A resource definition (`defineResource`): `{ type, rules, ... }`.
    if (typeof value["type"] === "string" && isRecord(value["rules"])) {
      resourceTypes.add(value["type"]);
    }
    for (const child of Object.values(value)) walk(child);
  };
  for (const mod of modules) {
    for (const [name, value] of Object.entries(mod)) {
      // Pre-1.0 shape: a `*ResourceTypes` record of plain strings.
      if (name.endsWith("ResourceTypes") && isRecord(value)) {
        for (const child of Object.values(value)) {
          if (typeof child === "string") resourceTypes.add(child);
        }
      }
      walk(value);
    }
  }
  return {
    ruleIds: [...ruleIds].toSorted(),
    resourceTypes: [...resourceTypes].toSorted(),
  };
}

if (import.meta.main) {
  const snapshot = snapshotAccessRegistry({ modules: await loadAccessModules() });
  await Bun.write(
    "scripts/access-registry.snapshot.json",
    `${JSON.stringify(snapshot, null, 2)}\n`,
  );
  console.log(
    `Wrote ${snapshot.ruleIds.length} rule ids and ${snapshot.resourceTypes.length} resource types.`,
  );
}
