/**
 * Argument handling for `scripts/run-tests.ts`.
 *
 * `bun run test <path>` must narrow the run, as `.claude/rules/testing.md`
 * promises. `bun test` itself treats positional arguments as path filters, but
 * the runner passes an explicit file list, so a positional argument would be
 * ignored (the whole suite ran). The runner therefore splits the arguments into
 * path filters (applied to the discovered files) and flags (forwarded).
 */

/** `bun test` flags that consume the NEXT argument as their value. */
const VALUE_FLAGS = new Set([
  "--timeout",
  "-t",
  "--test-name-pattern",
  "--rerun-each",
  "--max-concurrency",
  "--coverage-reporter",
  "--coverage-dir",
  "--reporter",
  "--reporter-outfile",
  "--seed",
  "--preload",
  "--env-file",
  "--config",
  "-c",
]);

export interface ParsedTestArgs {
  /** Positional path filters; a file runs when its path contains one of them. */
  filters: string[];
  /** Everything else, forwarded to `bun test` in the original order. */
  flags: string[];
}

export function parseTestArgs({ args }: { args: readonly string[] }): ParsedTestArgs {
  const filters: string[] = [];
  const flags: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg.startsWith("-")) {
      flags.push(arg);
      if (!arg.includes("=") && VALUE_FLAGS.has(arg) && index + 1 < args.length) {
        flags.push(args[++index]);
      }
    } else {
      filters.push(arg);
    }
  }
  return { filters, flags };
}

/** Normalise `./foo/` to `foo` so it substring-matches repo-relative paths. */
function normaliseFilter({ filter }: { filter: string }): string {
  // Trailing slashes trimmed with a loop: `/\/+$/` rescans every inner slash run.
  const withoutDot = filter.replace(/^\.\//, "");
  let end = withoutDot.length;
  while (end > 0 && withoutDot.charAt(end - 1) === "/") end--;
  return withoutDot.slice(0, end);
}

/** Keep the files matching any filter (all files when there are no filters). */
export function applyPathFilters({
  files,
  filters,
}: {
  files: readonly string[];
  filters: readonly string[];
}): string[] {
  if (filters.length === 0) return [...files];
  const needles = filters.map((filter) => normaliseFilter({ filter }));
  return files.filter((file) => needles.some((needle) => file.includes(needle)));
}
