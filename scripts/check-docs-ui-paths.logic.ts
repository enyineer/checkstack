/**
 * Pure logic for `bun run check:docs-ui-paths`: find the places where the docs
 * tell the reader WHERE something is in the app, and validate them against
 * the app's route data.
 *
 * Two kinds of mention are extracted from `docs/src/content/docs/**`:
 *
 * 1. App URL paths: inline code that is an app path (`` `/healthcheck/config` ``)
 *    and full app URLs (`http://localhost:3000/incident/config`). A path whose
 *    first segment is a known app mount is validated segment by segment
 *    against the route patterns (`:param`, `<param>`, `{param}`, `*`, `...`
 *    match any segment). Paths under other prefixes (`/api`, `/proc`, `/rest`)
 *    are not app pages and are ignored.
 * 2. UI location phrases: bold breadcrumb sequences such as
 *    `**Settings > Integrations**` or `**Settings -> Authentication -> Users**`.
 *    They are validated only when a label source is available (the IA tree from
 *    the Porcelain P3 work); without one they are listed as unverified.
 *
 * Route and label data come from pluggable sources so the IA tree can replace
 * the `createRoutes` parser without touching the scanner.
 */

/** One route pattern, e.g. `/healthcheck/config/:configId/edit`. */
export interface RoutePattern {
  path: string;
  /** Where the pattern came from (for messages). */
  source: string;
}

/** Supplies the app's route patterns (createRoutes parser today, IA tree later). */
export interface RouteSource {
  name: string;
  load(): Promise<RoutePattern[]>;
}

/** Supplies the known UI location labels (e.g. sidebar / settings labels). */
export interface LabelSource {
  name: string;
  /** Each entry is a full breadcrumb, e.g. ["Settings", "Integrations"]. */
  load(): Promise<string[][]>;
}

export interface PathMention {
  file: string;
  line: number;
  /** The path as written (without query / hash). */
  path: string;
  raw: string;
}

export interface PhraseMention {
  file: string;
  line: number;
  segments: string[];
  raw: string;
}

const INLINE_CODE_PATH = /`(\/[A-Za-z0-9][^`\s]*)`/g;
const APP_URL =
  /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|checkstack\.example\.com|<your-host>|your-checkstack-host)(?::\d+)?(\/(?:<[^>\s]+>|[^\s)`'"<>\]])*)/g;
/**
 * A bold run (`**...**`, one line, no `*` inside). Breadcrumb separators
 * (`>`, `->`, `→`, `›`) are checked afterwards with PHRASE_SEPARATOR: one flat
 * character class keeps the match linear (nested lazy quantifiers backtrack).
 */
const BOLD_PHRASE = /\*\*([^*\n]{1,200})\*\*/g;
const PHRASE_SEPARATOR = /\s(?:->|>|→|›)\s/;

function lineOf({ text, index }: { text: string; index: number }): number {
  let line = 1;
  for (let position = 0; position < index; position++) {
    if (text.codePointAt(position) === 10) line++;
  }
  return line;
}

/** Strip query string, hash and trailing slash. */
export function normalizePath(raw: string): string {
  let path = raw.split(/[?#]/)[0] ?? "";
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path;
}

/** Remove fenced code blocks so shell / config samples are not scanned. */
function withoutFencedCode(text: string): string {
  return text.replaceAll(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, (block) =>
    block.replaceAll(/[^\n]/g, " "),
  );
}

export function extractMentions({
  file,
  text,
}: {
  file: string;
  text: string;
}): { paths: PathMention[]; phrases: PhraseMention[] } {
  const scanned = withoutFencedCode(text);
  const paths: PathMention[] = [];
  const phrases: PhraseMention[] = [];

  for (const match of scanned.matchAll(INLINE_CODE_PATH)) {
    const raw = match[1] ?? "";
    paths.push({
      file,
      line: lineOf({ text: scanned, index: match.index }),
      path: normalizePath(raw),
      raw,
    });
  }
  for (const match of scanned.matchAll(APP_URL)) {
    // Drop sentence punctuation that follows a bare URL.
    const raw = (match[1] ?? "").replace(/[.,;:!]+$/, "");
    paths.push({
      file,
      line: lineOf({ text: scanned, index: match.index }),
      path: normalizePath(raw),
      raw: match[0],
    });
  }
  for (const match of scanned.matchAll(BOLD_PHRASE)) {
    const raw = match[1] ?? "";
    const segments = raw
      .split(PHRASE_SEPARATOR)
      .map((segment) => segment.trim())
      .filter((segment) => segment.length > 0);
    if (segments.length < 2) continue;
    phrases.push({
      file,
      line: lineOf({ text: scanned, index: match.index }),
      segments,
      raw,
    });
  }
  return { paths, phrases };
}

function splitSegments(path: string): string[] {
  return path.split("/").filter((segment) => segment.length > 0);
}

/** A doc path segment that stands for "any value". */
function isPlaceholder(segment: string): boolean {
  return (
    segment.startsWith(":") ||
    /^<[^>]+>$/.test(segment) ||
    /^\{[^}]+\}$/.test(segment) ||
    /^\$\{[^}]+\}$/.test(segment) ||
    segment === "*" ||
    segment === "..." ||
    segment === "…"
  );
}

/** Does a doc path match a route pattern (segment by segment)? */
export function pathMatchesPattern({
  path,
  pattern,
}: {
  path: string;
  pattern: string;
}): boolean {
  const docSegments = splitSegments(path);
  const patternSegments = splitSegments(pattern);
  // A trailing `*` / `...` in the doc covers any deeper route.
  const last = docSegments.at(-1);
  const docIsPrefix = last === "*" || last === "..." || last === "…";
  const compared = docIsPrefix ? docSegments.slice(0, -1) : docSegments;
  if (docIsPrefix) {
    if (patternSegments.length < compared.length) return false;
  } else if (patternSegments.length !== compared.length) {
    return false;
  }
  return compared.every((segment, index) => {
    const expected = patternSegments[index] ?? "";
    if (expected.startsWith(":") || expected === "*") return true;
    if (isPlaceholder(segment)) return false;
    return segment === expected;
  });
}

/** First path segments that belong to the app (the plugin mounts). */
export function appMounts({ patterns }: { patterns: RoutePattern[] }): Set<string> {
  const mounts = new Set<string>();
  for (const pattern of patterns) {
    const first = splitSegments(pattern.path)[0];
    if (first) mounts.add(first);
  }
  return mounts;
}

export interface PathProblem {
  mention: PathMention;
  /** Closest known routes under the same mount, for the message. */
  suggestions: string[];
}

export function validatePaths({
  mentions,
  patterns,
}: {
  mentions: PathMention[];
  patterns: RoutePattern[];
}): { checked: number; problems: PathProblem[] } {
  const mounts = appMounts({ patterns });
  const problems: PathProblem[] = [];
  let checked = 0;
  for (const mention of mentions) {
    const segments = splitSegments(mention.path);
    const first = segments[0];
    if (!first || !mounts.has(first)) continue;
    checked++;
    // A bare mount (`/auth`) names the plugin's area, not a page: accept it.
    if (segments.length === 1) continue;
    const ok = patterns.some((pattern) =>
      pathMatchesPattern({ path: mention.path, pattern: pattern.path }),
    );
    if (ok) continue;
    const suggestions = patterns
      .filter((pattern) => splitSegments(pattern.path)[0] === first)
      .map((pattern) => pattern.path)
      .toSorted()
      .slice(0, 8);
    problems.push({ mention, suggestions });
  }
  return { checked, problems };
}

export interface PhraseProblem {
  mention: PhraseMention;
}

/** Validate phrases against known breadcrumbs (case-insensitive prefix match). */
export function validatePhrases({
  mentions,
  labels,
}: {
  mentions: PhraseMention[];
  labels: string[][];
}): PhraseProblem[] {
  const known = new Set(
    labels.flatMap((breadcrumb) =>
      breadcrumb.map((_, index) =>
        breadcrumb
          .slice(0, index + 1)
          .map((label) => label.toLowerCase())
          .join(" > "),
      ),
    ),
  );
  const roots = new Set(labels.map((breadcrumb) => breadcrumb[0]?.toLowerCase()));
  return mentions
    .filter((mention) => roots.has(mention.segments[0]?.toLowerCase()))
    .filter(
      (mention) =>
        !known.has(
          mention.segments.map((segment) => segment.toLowerCase()).join(" > "),
        ),
    )
    .map((mention) => ({ mention }));
}

/**
 * Parse the route patterns declared with `createRoutes("<pluginId>", { ... })`
 * in a routes source file. Only string-literal paths are read; the full app
 * path is `/<pluginId><path>` (what `resolveRoute` builds).
 */
export function parseCreateRoutes({
  file,
  text,
}: {
  file: string;
  text: string;
}): RoutePattern[] {
  const patterns: RoutePattern[] = [];
  for (const call of text.matchAll(
    /createRoutes\(\s*["'`]([^"'`]+)["'`]\s*,\s*\{([\s\S]*?)\}\s*(?:,\s*\{([^{}]*)\}\s*)?\)/g,
  )) {
    const pluginId = call[1] ?? "";
    const body = call[2] ?? "";
    // Optional third argument `{ mount: "systems" }` (IA remount, plan D1).
    const mount = /mount\s*:\s*["'`]\/?([^"'`]*?)\/?["'`]/.exec(call[3] ?? "")?.[1];
    const prefix = mount === undefined ? `/${pluginId}` : mount ? `/${mount}` : "";
    for (const entry of body.matchAll(/:\s*["'`](\/[^"'`]*|)["'`]/g)) {
      const routePath = entry[1] ?? "";
      const full = `${prefix}${routePath.startsWith("/") ? routePath : `/${routePath}`}`;
      patterns.push({ path: normalizePath(full), source: file });
    }
  }
  return patterns;
}

export function formatReport({
  pathResult,
  phrases,
  phraseProblems,
  labelSourceName,
  routeSourceName,
  strict,
}: {
  pathResult: { checked: number; problems: PathProblem[] };
  phrases: PhraseMention[];
  phraseProblems: PhraseProblem[] | undefined;
  labelSourceName: string | undefined;
  routeSourceName: string;
  strict: boolean;
}): string[] {
  const lines: string[] = [];
  const mark = strict ? "✗" : "!";
  if (pathResult.problems.length > 0) {
    lines.push(
      `${mark} ${pathResult.problems.length} app path(s) in the docs match no route (${routeSourceName}):`,
    );
    for (const { mention, suggestions } of pathResult.problems) {
      lines.push(`  - ${mention.file}:${mention.line}  ${mention.raw}`);
      if (suggestions.length > 0) {
        lines.push(`      known under this mount: ${suggestions.join(", ")}`);
      }
    }
    lines.push("");
  }
  if (phraseProblems && phraseProblems.length > 0) {
    lines.push(
      `${mark} ${phraseProblems.length} UI location phrase(s) match no known location (${labelSourceName}):`,
    );
    for (const { mention } of phraseProblems) {
      lines.push(`  - ${mention.file}:${mention.line}  **${mention.raw}**`);
    }
    lines.push("");
  }
  lines.push(
    `App paths: ${pathResult.checked} checked against ${routeSourceName}, ${pathResult.problems.length} unknown.`,
    phraseProblems
      ? `UI location phrases: ${phrases.length} found, ${phraseProblems.length} unknown (${labelSourceName}).`
      : `UI location phrases: ${phrases.length} found, not validated (no label source yet; the IA tree adds one).`,
  );
  if (!strict && pathResult.problems.length + (phraseProblems?.length ?? 0) > 0) {
    lines.push("Report-only mode: run with --strict to fail on unknown locations.");
  }
  return lines;
}
