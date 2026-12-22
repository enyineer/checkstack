import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { extractErrorMessage } from "@checkstack/common";
import { z } from "zod";

/**
 * Do the migrations a backend ships produce the tables its code uses?
 *
 * A schema change without `bun run generate`, or an edited old migration,
 * passes the types and the tests (their database is migrated from scratch, or
 * mocked) and then fails on every installed instance with "column does not
 * exist". drizzle-kit writes a snapshot of the schema next to each migration, so
 * the last one must describe the schema module.
 */

const journalSchema = z.object({
  entries: z.array(z.object({ idx: z.number(), tag: z.string() })),
});

/** The parts of a drizzle snapshot that describe the database. */
const DESCRIBING_KEYS = [
  "tables",
  "enums",
  "schemas",
  "sequences",
  "roles",
  "policies",
  "views",
] as const;

/** Drop what says nothing, so a snapshot of an older drizzle-kit compares equal. */
function meaningful(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => meaningful(entry));
  if (typeof value !== "object" || value === null) return value;
  const entries = Object.entries(value)
    .map(([key, entry]) => [key, meaningful(entry)] as const)
    .filter(
      ([, entry]) =>
        entry !== undefined &&
        entry !== false &&
        !(typeof entry === "object" && entry !== null && Object.keys(entry).length === 0),
    )
    .toSorted(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries);
}

/** Names of what differs between two snapshots, e.g. `table public.items`. Pure. */
export function diffSnapshots({
  shipped,
  current,
}: {
  shipped: Record<string, unknown>;
  current: Record<string, unknown>;
}): string[] {
  const differences: string[] = [];
  for (const key of DESCRIBING_KEYS) {
    const before = (shipped[key] ?? {}) as Record<string, unknown>;
    const after = (current[key] ?? {}) as Record<string, unknown>;
    for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (
        JSON.stringify(meaningful(before[name])) !==
        JSON.stringify(meaningful(after[name]))
      ) {
        differences.push(`${key.replace(/ies$/, "y").replace(/s$/, "")} ${name.replace(/^public\./, "")}`);
      }
    }
  }
  return differences.toSorted();
}

/** Audit one backend package (or the backend part of a single-package plugin). */
export async function auditMigrations({
  dir,
  sourceDir,
}: {
  dir: string;
  /** Where the backend's code is, relative to `dir`. */
  sourceDir: string;
}): Promise<string[]> {
  const schemaFile = path.join(dir, sourceDir, "schema.ts");
  if (!existsSync(schemaFile)) return [];
  const journalFile = path.join(dir, "drizzle", "meta", "_journal.json");
  const last = existsSync(journalFile)
    ? journalSchema.parse(JSON.parse(readFileSync(journalFile, "utf8"))).entries.at(-1)
    : undefined;
  const snapshotFile =
    last &&
    path.join(
      dir,
      "drizzle",
      "meta",
      `${last.tag.split("_")[0]}_snapshot.json`,
    );

  let current: Record<string, unknown>;
  try {
    // The plugin's own drizzle-kit: the one its `generate` script runs.
    const kit = (await import(Bun.resolveSync("drizzle-kit/api", dir))) as {
      generateDrizzleJson: (schema: Record<string, unknown>) => Record<string, unknown>;
    };
    current = kit.generateDrizzleJson(
      (await import(schemaFile)) as Record<string, unknown>,
    );
  } catch (error) {
    return [
      `Could not compare ${sourceDir}/schema.ts with the migrations: ${extractErrorMessage(error).split("\n")[0]}. Keep drizzle-kit in the package's devDependencies.`,
    ];
  }
  if (snapshotFile && !existsSync(snapshotFile)) {
    return [
      `drizzle/meta/${path.basename(snapshotFile)} is missing. Restore it from version control: \`bun run generate\` builds the next migration from it.`,
    ];
  }
  const differences = diffSnapshots({
    shipped: snapshotFile
      ? (JSON.parse(readFileSync(snapshotFile, "utf8")) as Record<string, unknown>)
      : {},
    current,
  });
  return differences.length === 0
    ? []
    : [
        `${sourceDir}/schema.ts is ahead of the migrations in drizzle/ (${differences.join(", ")}). Run \`bun run generate\` and commit the new migration. Never edit an existing one: databases that ran it would skip the change.`,
      ];
}
