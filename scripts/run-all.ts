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
    "generate:release-version",
    "generate:builtin-plugin-ids",
    "generate:baselines",
    "generate:api-snapshots",
    "generate:export-snapshots",
    "generate:api-report",
    // Writes docs pages, which the docs index is built from.
    "generate:extension-catalog",
    "generate:docs-index",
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
    "check:docs-links",
    "check:docs-ui-paths",
    "check:storybook",
  ],
} as const;

const GroupSchema = z.enum(["generate", "check"]);

async function run({ cmd }: { cmd: string[] }): Promise<boolean> {
  console.log(`\n$ ${cmd.join(" ")}`);
  const proc = Bun.spawn(cmd, { stdout: "inherit", stderr: "inherit" });
  return (await proc.exited) === 0;
}

function runScript({ script }: { script: string }): Promise<boolean> {
  return run({ cmd: ["bun", "run", ...script.split(" ")] });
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
  // The SDK depends on every plugin's contract, so a new plugin adds one to its
  // package.json; the scripts after it need the package linked.
  if (script === "generate:sdk" && !(await run({ cmd: ["bun", "install"] }))) {
    failed.push("bun install");
  }
}

if (failed.length > 0) {
  console.error(`\n${failed.length} ${group} step(s) failed:`);
  for (const script of failed) console.error(`  - ${script}`);
  process.exitCode = 1;
} else {
  console.log(`\nAll ${group} steps passed.`);
}
