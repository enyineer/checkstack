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
 *   its migrations: generation must find nothing to do, and must leave no
 *   change inside any `drizzle/` folder. Fix a failure by running
 *   `bun run --filter '<package>' generate` and committing the NEW migration;
 *   never edit an existing one (`.claude/rules/migrations.md`).
 */
import path from "node:path";
import { findMigratablePackages } from "./migrate-generate.logic";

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

if (check) {
  const dirs = packages.map((pkg) => `${pkg.dir}/drizzle`);
  const status = await run({ cmd: ["git", "status", "--porcelain", "--", ...dirs] });
  if (status.out.trim().length > 0) {
    problems.push(
      `generating migrations changed files; a schema is ahead of its migrations:\n${status.out.trim()}`,
    );
  }
}

if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`\n${packages.length} packages with migrations, all in step with their schema.`);
