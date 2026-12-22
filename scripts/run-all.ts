/**
 * Umbrella runner behind `bun run generate` and `bun run check`.
 *
 * Runs the repo's individual `generate:*` / `check:*` scripts one after the
 * other and reports every failure at the end, so one run shows everything that
 * is stale. CI keeps calling the individual scripts (it needs their per-step
 * output and `--base` flags); this is the one command to run locally.
 */
import { z } from "zod";

const GROUPS = {
  generate: [
    "generate:sdk",
    "migrate:generate",
    "generate:docs-index",
    "generate:release-version",
    "generate:builtin-plugin-ids",
    "generate:api-snapshots",
    "generate:export-snapshots",
    "generate:api-report",
    "generate:extension-catalog",
    "generate:package-readmes",
    "generate:embed-schema",
    "typecheck:references:generate",
  ],
  check: [
    "typecheck:references:check",
    "generate:sdk:check",
    "check:migrations",
    "generate:docs-index:check",
    "generate:release-version:check",
    "generate:builtin-plugin-ids:check",
    "generate:embed-schema:check",
    "generate:export-snapshots:check",
    "generate:api-report:check",
    "check:api-report",
    "generate:extension-catalog:check",
    "generate:package-readmes:check",
    "deps:check",
    "audit:overrides:check",
    "check:manage-capabilities",
    "check:capabilities",
    "check:ia",
    "check:tour",
    "check:changesets",
    "check:dependency-direction",
    "check:ai-exposure",
    "check:input-bounds",
    "check:api-docs",
    "check:api-stability",
    "check:ai-surface",
    "check:plugin-pack",
    "check:story-coverage",
    "check:disclosure",
    "check:ui-kit",
    "check:docs-ui-paths",
    "check:storybook",
  ],
} as const;

const GroupSchema = z.enum(["generate", "check"]);

async function runScript({ script }: { script: string }): Promise<boolean> {
  console.log(`\n$ bun run ${script}`);
  const proc = Bun.spawn(["bun", "run", ...script.split(" ")], {
    stdout: "inherit",
    stderr: "inherit",
  });
  return (await proc.exited) === 0;
}

/** `--skip <script>` leaves a script out, for a caller that has its own step for it. */
const skipped = new Set(
  process.argv.flatMap((arg, index) =>
    process.argv[index - 1] === "--skip" ? [arg] : [],
  ),
);

const group = GroupSchema.parse(process.argv[2]);
const failed: string[] = [];
for (const script of GROUPS[group]) {
  if (skipped.has(script)) continue;
  if (!(await runScript({ script }))) failed.push(script);
}

if (failed.length > 0) {
  console.error(`\n${failed.length} ${group} step(s) failed:`);
  for (const script of failed) console.error(`  - ${script}`);
  process.exitCode = 1;
} else {
  console.log(`\nAll ${group} steps passed.`);
}
