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
 *    They are validated against the IA tree labels (level-1 nodes, settings
 *    sections, every route's `ia.label` and page sections). Settings pages are
 *    often written without their section (`Settings > Integrations`), so a
 *    phrase is valid when it is an in-order subsequence of a real trail.
 *
 * A path that matches a route's `legacy:` entry or a plugin's function redirect
 * is NOT unknown: it is reported as "legacy, redirects to X".
 *
 * Route data is read from the REAL `createRoutes` exports of every
 * `*-common/src/routes.ts` (so mounts, legacy paths and `ia` come from the
 * same objects the app uses), not parsed from source text.
 */

import { isExemptPlacement, type IaPlacement } from "../core/common/src/ia.ts";
import { isMessageRef, resolveText, type Text } from "../core/common/src/text.ts";
import { trimCharsEnd } from "../core/common/src/trim-chars.ts";
import { buildIaTree, iaTrail } from "../core/frontend-api/src/ia-tree.ts";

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

/** An old URL the app still accepts and redirects. */
export interface LegacyPath {
  /** Old path pattern, e.g. `/auth/teams`. */
  path: string;
  /** Where it redirects to (a canonical path, or a note for a function redirect). */
  target: string;
  source: string;
}

/** Everything the checker learns about the app's URLs. */
export interface RouteModel {
  patterns: RoutePattern[];
  legacy: LegacyPath[];
  /** Full breadcrumbs from the IA tree, e.g. ["Settings", "Organization", "Secrets"]. */
  breadcrumbs: string[][];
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
  /**
   * The sentence around the path says it redirects ("old links redirect",
   * "`/a` redirects to `/b`"): a legacy path there documents the redirect on
   * purpose and is valid. Anywhere else a legacy path is a stale link.
   */
  documentsRedirect?: boolean;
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

/** The text of the line holding `index`. */
function lineTextAt({ text, index }: { text: string; index: number }): string {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end === -1 ? undefined : end);
}

const REDIRECT_WORDING = /\bredirect/i;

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
      documentsRedirect: REDIRECT_WORDING.test(lineTextAt({ text: scanned, index: match.index })),
    });
  }
  for (const match of scanned.matchAll(APP_URL)) {
    // Drop sentence punctuation that follows a bare URL.
    const raw = trimCharsEnd({ value: match[1] ?? "", chars: ".,;:!" });
    paths.push({
      file,
      line: lineOf({ text: scanned, index: match.index }),
      path: normalizePath(raw),
      raw: match[0],
      documentsRedirect: REDIRECT_WORDING.test(lineTextAt({ text: scanned, index: match.index })),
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
export function appMounts({
  patterns,
  legacy = [],
}: {
  patterns: RoutePattern[];
  legacy?: LegacyPath[];
}): Set<string> {
  const mounts = new Set<string>();
  for (const pattern of [...patterns, ...legacy]) {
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

export interface LegacyHit {
  mention: PathMention;
  entry: LegacyPath;
}

export interface PathResult {
  checked: number;
  problems: PathProblem[];
  /**
   * Mentions of an old URL used as a link (a failure: point at the canonical
   * URL). A mention in a sentence that documents the redirect is counted in
   * `documentedRedirects` instead.
   */
  legacyHits: LegacyHit[];
  /** Old URLs named on purpose, in a sentence that says they redirect. */
  documentedRedirects: number;
}

export function validatePaths({
  mentions,
  patterns,
  legacy = [],
}: {
  mentions: PathMention[];
  patterns: RoutePattern[];
  legacy?: LegacyPath[];
}): PathResult {
  const mounts = appMounts({ patterns, legacy });
  const problems: PathProblem[] = [];
  const legacyHits: LegacyHit[] = [];
  let documentedRedirects = 0;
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
    const entry = legacy.find((candidate) =>
      pathMatchesPattern({ path: mention.path, pattern: candidate.path }),
    );
    if (entry) {
      if (mention.documentsRedirect) documentedRedirects++;
      else legacyHits.push({ mention, entry });
      continue;
    }
    const suggestions = patterns
      .filter((pattern) => splitSegments(pattern.path)[0] === first)
      .map((pattern) => pattern.path)
      .toSorted()
      .slice(0, 8);
    problems.push({ mention, suggestions });
  }
  return { checked, problems, legacyHits, documentedRedirects };
}

export interface PhraseProblem {
  mention: PhraseMention;
}

/**
 * Validate phrases against the known breadcrumbs. Only phrases whose first
 * segment is a known root label (Settings, Systems, ...) are checked. A phrase
 * is valid when it is an in-order subsequence of a real trail that starts with
 * the same root: docs write `Settings > Integrations` for the trail
 * Settings > Organization > Integrations.
 */
export function validatePhrases({
  mentions,
  labels,
}: {
  mentions: PhraseMention[];
  labels: string[][];
}): PhraseProblem[] {
  const trails = labels.map((breadcrumb) =>
    breadcrumb.map((label) => label.toLowerCase()),
  );
  const roots = new Set(trails.map((trail) => trail[0]));
  return mentions
    .filter((mention) => roots.has(mention.segments[0]?.toLowerCase()))
    .filter((mention) => {
      const wanted = mention.segments.map((segment) => segment.toLowerCase());
      return !trails.some(
        (trail) => trail[0] === wanted[0] && isSubsequence({ wanted, trail }),
      );
    })
    .map((mention) => ({ mention }));
}

function isSubsequence({
  wanted,
  trail,
}: {
  wanted: string[];
  trail: string[];
}): boolean {
  let at = 0;
  for (const label of trail) {
    if (label === wanted[at]) at++;
    if (at === wanted.length) return true;
  }
  return false;
}

/** The route fields of a `createRoutes` definition the checker reads. */
export interface ModuleRoute {
  id: string;
  pluginId: string;
  fullPath: string;
  legacy?: readonly string[];
  ia?: IaPlacement;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isModuleRoute(value: unknown): value is ModuleRoute {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.pluginId === "string" &&
    typeof value.fullPath === "string"
  );
}

interface FunctionRedirect {
  from: string;
  to: (context: {
    params: Record<string, string>;
    search: URLSearchParams;
  }) => string;
}

function isFunctionRedirect(value: unknown): value is FunctionRedirect {
  return (
    isRecord(value) &&
    typeof value.from === "string" &&
    typeof value.to === "function"
  );
}

/** Evaluate a function redirect with placeholder params, for the report. */
function redirectTarget({ redirect }: { redirect: FunctionRedirect }): string {
  const params: Record<string, string> = {};
  for (const segment of redirect.from.split("/")) {
    if (segment.startsWith(":")) params[segment.slice(1)] = segment;
  }
  try {
    return redirect.to({ params, search: new URLSearchParams() });
  } catch {
    return "(depends on the query string)";
  }
}

/**
 * Build the route model from the exports of every `*-common/src/routes.ts`:
 * `PluginRoutes` objects (canonical paths with the plugin mount applied, `legacy`
 * paths, `ia` placement) and arrays of function redirects (`{ from, to }`).
 */
export function collectRouteModel({
  modules,
}: {
  modules: ReadonlyArray<{ file: string; exports: Record<string, unknown> }>;
}): RouteModel {
  const patterns: RoutePattern[] = [];
  const legacy: LegacyPath[] = [];
  const routes: ModuleRoute[] = [];
  for (const { file, exports } of modules) {
    for (const value of Object.values(exports)) {
      if (
        isRecord(value) &&
        isRecord(value.routes) &&
        typeof value.pluginId === "string"
      ) {
        for (const route of Object.values(value.routes)) {
          if (!isModuleRoute(route)) continue;
          routes.push(route);
          const canonical = normalizePath(route.fullPath);
          patterns.push({ path: canonical, source: file });
          for (const old of route.legacy ?? []) {
            legacy.push({
              path: normalizePath(old),
              target: canonical,
              source: file,
            });
          }
        }
      } else if (
        Array.isArray(value) &&
        value.length > 0 &&
        value.every((entry) => isFunctionRedirect(entry))
      ) {
        for (const redirect of value as FunctionRedirect[]) {
          legacy.push({
            path: normalizePath(redirect.from),
            target: normalizePath(redirectTarget({ redirect })),
            source: file,
          });
        }
      }
    }
  }
  return {
    patterns: dedupeBy({ list: patterns, key: (pattern) => pattern.path }),
    legacy: dedupeBy({ list: legacy, key: (entry) => entry.path }),
    breadcrumbs: buildBreadcrumbLabels({
      routes: withContributedSections({ routes, modules }),
    }),
  };
}

interface SectionContribution {
  pageId: string;
  section: { id: string; label: Text };
}

function isSectionContribution(value: unknown): value is SectionContribution {
  return (
    isRecord(value) &&
    typeof value.pageId === "string" &&
    isRecord(value.section) &&
    typeof value.section.id === "string" &&
    (typeof value.section.label === "string" ||
      isMessageRef(value.section.label))
  );
}

/**
 * Add the settings sections other plugins contribute to a page (exported
 * `{ pageId, section }` contributions) to that page route's `ia.sections`,
 * the way the shell's route resolver does, so "Settings > ... > <section>"
 * phrases resolve.
 */
function withContributedSections({
  routes,
  modules,
}: {
  routes: readonly ModuleRoute[];
  modules: ReadonlyArray<{ exports: Record<string, unknown> }>;
}): ModuleRoute[] {
  const byPage = new Map<string, { id: string; label: Text }[]>();
  for (const { exports } of modules) {
    for (const value of Object.values(exports)) {
      if (!isSectionContribution(value)) continue;
      const list = byPage.get(value.pageId) ?? [];
      list.push({ id: value.section.id, label: value.section.label });
      byPage.set(value.pageId, list);
    }
  }
  return routes.map((route) => {
    const extra = byPage.get(route.fullPath.replace(/^\/settings\//, ""));
    if (extra === undefined || route.ia === undefined || !("parent" in route.ia)) {
      return route;
    }
    const own = route.ia.sections ?? [];
    return { ...route, ia: { ...route.ia, sections: [...own, ...extra] } };
  });
}

function dedupeBy<T>({
  list,
  key,
}: {
  list: T[];
  key: (item: T) => string;
}): T[] {
  const seen = new Set<string>();
  return list.filter((item) => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/**
 * Every breadcrumb the IA tree can show, label by label: each route's trail
 * (and every prefix of it: a settings section, a parent page) and each
 * route's page sections appended to its trail. Routes outside the IA
 * (`exempt`) have none.
 */
export function buildBreadcrumbLabels({
  routes,
}: {
  routes: readonly ModuleRoute[];
}): string[][] {
  const tree = buildIaTree({
    routes: routes.map((route) => ({
      id: route.id,
      path: route.fullPath,
      ia: route.ia,
    })),
  });
  const breadcrumbs: string[][] = [];
  const seen = new Set<string>();
  const add = (labels: string[]) => {
    const key = labels.join(" > ").toLowerCase();
    if (labels.length === 0 || seen.has(key)) return;
    seen.add(key);
    breadcrumbs.push(labels);
  };
  for (const route of routes) {
    if (route.ia === undefined || isExemptPlacement(route.ia)) continue;
    const trail = iaTrail({ tree, routeId: route.id }).map(
      (item) => resolveText(item.label),
    );
    for (let length = 1; length <= trail.length; length++) {
      add(trail.slice(0, length));
    }
    const sections = "sections" in route.ia ? (route.ia.sections ?? []) : [];
    for (const section of sections) add([...trail, resolveText(section.label)]);
  }
  return breadcrumbs;
}

export function formatReport({
  pathResult,
  phrases,
  phraseProblems,
  labelSourceName,
  routeSourceName,
}: {
  pathResult: PathResult;
  phrases: PhraseMention[];
  phraseProblems: PhraseProblem[] | undefined;
  labelSourceName: string | undefined;
  routeSourceName: string;
}): string[] {
  const lines: string[] = [];
  const mark = "✗";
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
  if (pathResult.legacyHits.length > 0) {
    lines.push(
      `${mark} ${pathResult.legacyHits.length} app path(s) in the docs are legacy URLs (link the canonical URL; name an old URL only in a sentence that says it redirects):`,
    );
    for (const { mention, entry } of pathResult.legacyHits) {
      lines.push(
        `  - ${mention.file}:${mention.line}  ${mention.raw}  (legacy, redirects to ${entry.target})`,
      );
    }
    lines.push("");
  }
  lines.push(
    `App paths: ${pathResult.checked} checked against ${routeSourceName}, ${pathResult.problems.length} unknown, ${pathResult.legacyHits.length} legacy, ${pathResult.documentedRedirects} documented redirect(s).`,
    phraseProblems
      ? `UI location phrases: ${phrases.length} found, ${phraseProblems.length} unknown (${labelSourceName}).`
      : `UI location phrases: ${phrases.length} found, not validated (no label source).`,
  );
  return lines;
}

/**
 * A UI location written into source text (an API description, an AI
 * guidance string, an error message): `Settings > Integrations`, with or
 * without bold. Labels are words separated by single spaces; the run ends at
 * the first character that is not a letter, digit or space.
 */
const SOURCE_PHRASE =
  /\bSettings(?: (?:->|>|→|›) [A-Za-z][A-Za-z0-9-]*(?: [A-Za-z0-9-]+)*)+/g;

/**
 * Extract the UI locations a source file states (see {@link SOURCE_PHRASE}).
 * The last label of a match may run on into the sentence ("Settings >
 * Integrations to connect"), so {@link validateSourcePhrases} also accepts a
 * phrase whose last label is a word-prefix of the match.
 */
export function extractSourcePhrases({
  file,
  text,
}: {
  file: string;
  text: string;
}): PhraseMention[] {
  const mentions: PhraseMention[] = [];
  const lines = text.split("\n");
  for (const match of text.matchAll(SOURCE_PHRASE)) {
    const raw = match[0];
    const line = text.slice(0, match.index).split("\n").length;
    // Comments are for developers; only text a user can read is checked.
    if (/^\s*(?:\/\/|\/?\*)/.test(lines[line - 1] ?? "")) continue;
    mentions.push({
      file,
      line,
      segments: raw.split(PHRASE_SEPARATOR).map((segment) => segment.trim()),
      raw,
    });
  }
  return mentions;
}

/**
 * Validate source-text locations: valid when the phrase, with its last label
 * cut back to some leading run of its words, is a real trail (see
 * {@link validatePhrases}).
 */
export function validateSourcePhrases({
  mentions,
  labels,
}: {
  mentions: PhraseMention[];
  labels: string[][];
}): PhraseProblem[] {
  return mentions
    .filter((mention) => {
      const head = mention.segments.slice(0, -1);
      const words = (mention.segments.at(-1) ?? "").split(" ");
      for (let n = words.length; n >= 1; n--) {
        const candidate = {
          ...mention,
          segments: [...head, words.slice(0, n).join(" ")],
        };
        if (validatePhrases({ mentions: [candidate], labels }).length === 0) {
          return false;
        }
      }
      return true;
    })
    .map((mention) => ({ mention }));
}
