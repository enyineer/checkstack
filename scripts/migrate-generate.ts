#!/usr/bin/env bun
/**
 * `bun run migrate:generate [--check]`
 *
 * Runs `generate` (the shared `checkstack-migrate-generate`, one drizzle
 * config for every backend) for EVERY package that owns migrations.
 *
 * - Without a flag it generates the next migration of each package whose
 *   `src/schema.ts` changed (the same as running one package's `generate`).
 * - `--check` (CI, `bun run check`) fails when any package's schema is ahead of
 *   its migrations. It answers from DISK, not from git, so it is also right
 *   while the migration you just generated is not committed yet: it snapshots
 *   every `drizzle/` folder, runs the generators, fails when they created,
 *   changed or removed any file, and ALWAYS restores the folders exactly as
 *   they were. Fix a failure by running
 *   `bun run --filter '<package>' generate` and committing the NEW migration;
 *   never edit an existing one (`.claude/rules/migrations.md`).
 */
import path from "node:path";
import {
  diffSnapshots,
  findMigratablePackages,
  restoreSnapshot,
  snapshotDirs,
} from "./migrate-generate.logic";

const ROOT = path.join(import.meta.dir, "..");
const check = process.argv.includes("--check");

async function run({ cmd }: { cmd: string[] }): Promise<{ ok: boolean; out: string }> {
  const proc = Bun.spawn(cmd, { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { ok: (await proc.exited) === 0, out: stdout + stderr };
}

const { packages, missingScript } = findMigratablePackages({ root: ROOT });
const problems: string[] = missingScript.map(
  (pkg) =>
    `${pkg.name}: its "generate" script must be "checkstack-migrate-generate" (the one shared drizzle config).`,
);

const drizzleDirs = packages.map((pkg) => `${pkg.dir}/drizzle`);
const before = check ? snapshotDirs({ root: ROOT, dirs: drizzleDirs }) : undefined;

for (const pkg of packages) {
  const result = await run({
    cmd: ["bun", "run", "--filter", pkg.name, "generate"],
  });
  if (!result.ok) {
    problems.push(`${pkg.name}: generate failed\n${result.out.trim()}`);
    continue;
  }
  console.log(`${pkg.name}: ${/No schema changes/.test(result.out) ? "up to date" : "generated"}`);
}

if (before) {
  const after = snapshotDirs({ root: ROOT, dirs: drizzleDirs });
  const { created, modified, removed } = diffSnapshots({ before, after });
  restoreSnapshot({ root: ROOT, before, after });
  if (created.length + modified.length + removed.length > 0) {
    problems.push(
      `a schema is ahead of its migrations (the generators would ${[
        created.length > 0 ? `create ${created.join(", ")}` : "",
        modified.length > 0 ? `change ${modified.join(", ")}` : "",
        removed.length > 0 ? `remove ${removed.join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("; ")}). Run \`bun run --filter '<package>' generate\` and keep the NEW migration.`,
    );
  }
}

if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`\n${packages.length} packages with migrations, all in step with their schema.`);
