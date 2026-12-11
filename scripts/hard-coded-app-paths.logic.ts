/**
 * Pure logic for the hard-coded app path guard (`hard-coded-app-paths.test.ts`).
 *
 * `.claude/rules/ia-placement.md` rule 7: never hard-code an app path; build it
 * with `resolveRoute(fooRoutes.routes.x, params)`, `resolveSettingsPath(...)`
 * or `systemFilterHref(...)`. Route declarations (`routes.ts`,
 * `settings.ts`, the `legacy: [...]` lists) are the one place a path is
 * written down.
 *
 * A finding is a string or template literal in source code that STARTS with
 * an app mount (`/settings`, `/incidents`, `/dashboards`, ...) followed by
 * `/`, `?`, `#` or the end of the literal, or that hand-builds the
 * system filter query (`?system=`).
 */

export interface HardCodedPathFinding {
  file: string;
  line: number;
  text: string;
  kind: "app-path" | "system-filter";
}

/** Escape a string for a RegExp. */
function escapeRegExp({ value }: { value: string }): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * The regex that finds a literal opening with one of `mounts`. The mount must
 * be followed by a path/query boundary, so `/settingsFoo` or `/systemsX` do
 * not match.
 */
export function appPathPattern({
  mounts,
}: {
  mounts: readonly string[];
}): RegExp {
  const alternatives = [...mounts]
    .toSorted((a, b) => b.length - a.length)
    .map((mount) => escapeRegExp({ value: mount }))
    .join("|");
  return new RegExp(String.raw`["'\x60](?:${alternatives})(?=[/?#"'\x60$])`);
}

const SYSTEM_FILTER_PATTERN =
  /[?&]system=|\.(?:get|set|has|delete|getAll|append)\(\s*["']system(?:Id)?["']/;

/** Lines that are comments (JSDoc, `//`) are documentation, not code. */
function isCommentLine({ line }: { line: string }): boolean {
  const trimmed = line.trimStart();
  return (
    trimmed.startsWith("//") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("/*")
  );
}

/** Scan one source file. */
export function findHardCodedPaths({
  file,
  source,
  mounts,
}: {
  file: string;
  source: string;
  mounts: readonly string[];
}): HardCodedPathFinding[] {
  const pattern = appPathPattern({ mounts });
  const findings: HardCodedPathFinding[] = [];
  const lines = source.split("\n");
  for (const [index, line] of lines.entries()) {
    if (isCommentLine({ line })) continue;
    if (pattern.test(line)) {
      findings.push({ file, line: index + 1, text: line.trim(), kind: "app-path" });
    } else if (SYSTEM_FILTER_PATTERN.test(line)) {
      findings.push({
        file,
        line: index + 1,
        text: line.trim(),
        kind: "system-filter",
      });
    }
  }
  return findings;
}

/**
 * Files that DECLARE paths (route specs, settings descriptors, redirect
 * tables) and files that are not app code (tests, stories, generated output,
 * the e2e suite and fixtures) are not scanned.
 */
export function isScannedFile({ file }: { file: string }): boolean {
  if (!/\.(ts|tsx)$/.test(file)) return false;
  if (/\.(test|spec|stories|it\.test)\.tsx?$/.test(file)) return false;
  if (/(^|\/)(node_modules|dist|generated|__fixtures__|fixtures|testing|e2e)\//.test(file)) {
    return false;
  }
  if (/\/src\/(routes|settings)\.ts$/.test(file)) return false;
  return true;
}
