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

/** Normalize `./foo/` to `foo` so it substring-matches repo-relative paths. */
function normalizeFilter({ filter }: { filter: string }): string {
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
  const needles = filters.map((filter) => normalizeFilter({ filter }));
  return files.filter((file) => needles.some((needle) => file.includes(needle)));
}

// `ink` pulls in `yoga-layout`, which crashes under Bun's per-file isolation.
// Ink files must run in the shared (non-isolated) pass; this check wins over
// the isolation heuristic below.
const INK_IMPORT = /from\s+["'](ink|ink-testing-library|yoga-layout)/;

// A file must be ISOLATED (own fresh global) iff it leaks state across the
// shared-process file boundary. Biased toward OVER-isolation: a false positive
// just runs one extra file isolated (a few ms), whereas a false negative lets
// a polluter into the shared pass and breaks a distant, innocent test. Kept in
// lock-step with the `no-shared-process-test-pollution` ESLint rule.
const POLLUTES_SHARED_STATE =
  /(?:^|[^.\w])mock\.module\s*\(|(?:globalThis|global)\.[A-Za-z_$][\w$]*\s*=|^[ \t]*process\.env\.[A-Za-z_$][\w$]*\s*=|spyOn\s*\(\s*(?:globalThis|global|window)\b/m;

// Registering a DOM (happy-dom) replaces process globals such as `Response`,
// `Headers` and `fetch`. A `.ts` test that loads the frontend test setup would
// otherwise run in the shared pass and break every later file that spawns a
// process or speaks HTTP (`new Response(stream).bytes` stops existing).
// The setup package's own tests load it by a relative path.
const DOM_SETUP_PACKAGE = "core/test-dom-setup/";
const REGISTERS_DOM =
  /test-utils-frontend\/setup|@checkstack\/test-dom-setup|GlobalRegistrator|@happy-dom\//;

// A test that boots every plugin through the registration capture harness runs
// the plugins' init code, which installs process-wide singletons (e.g. the
// script sandbox policy provider). In the shared pass those leak into every
// later file, so isolate it.
const BOOTS_EVERY_PLUGIN = /doctor\/capture-registrations/;

/** Which pass a test file runs in: one shared process, or its own global. */
export function classifyTestFile({
  file,
  source,
}: {
  file: string;
  source: string;
}): "shared" | "isolated" {
  if (INK_IMPORT.test(source)) return "shared";
  if (
    file.endsWith(".tsx") ||
    file.startsWith(DOM_SETUP_PACKAGE) ||
    POLLUTES_SHARED_STATE.test(source) ||
    REGISTERS_DOM.test(source) ||
    BOOTS_EVERY_PLUGIN.test(source)
  ) {
    return "isolated";
  }
  return "shared";
}
