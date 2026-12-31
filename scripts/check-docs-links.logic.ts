/**
 * Pure logic of `bun run check:docs-links`.
 *
 * Two promises about every link from the app to the docs:
 *
 * 1. ONE helper builds them. `docsPath` / `docsUrl` in
 *    `core/common/src/docs-links.ts` are the only places that write a docs path
 *    (`/checkstack/...`) or the address of the published docs site. Anything
 *    else that does is a link that can drift from the real page, or break on a
 *    deployed instance (a bare `/checkstack/...` resolves against the operator's
 *    own domain, a github.io address does not follow the running version).
 * 2. Every page and heading the app links to EXISTS under
 *    `docs/src/content/docs`.
 */

/** A raw docs link found in source. */
export interface RawDocsLink {
  file: string;
  line: number;
  text: string;
}

/**
 * Packages that are published or deployed on their own and so cannot import the
 * helper. Their docs links are not banned; each must still resolve to a real
 * page (see {@link findStandaloneLinkTargets}).
 */
export const STANDALONE_PACKAGES: readonly string[] = ["core/eslint-plugin/"];

/** The helper itself, and the base path it builds on. */
export const HELPER_FILES: ReadonlySet<string> = new Set([
  "core/common/src/docs-links.ts",
  "core/common/src/docs-base.ts",
]);

/**
 * A docs path or site address written out: `/checkstack/<page>`, a bare
 * `"/checkstack"`, `/user-guide/...`, `/developer-guide/...` (the old help-data
 * form) or the published site. `/.checkstack/`, `@checkstack/`, `api/checkstack`
 * and the like are different things and stay out (the character before the
 * slash must not be a word character, `.`, `@` or `-`).
 */
const RAW_DOCS_LINK =
  /(?<![\w.@/:-])\/(?:checkstack(?=\/(?:[a-z-]{4,}\/|\*|["'`])|["'`]\s*[,;)\]}:])|(?:user-guide|developer-guide)(?=\/|["'`]))|enyineer\.github\.io\/checkstack/;

function isCommentLine(line: string): boolean {
  const trimmed = line.trimStart();
  return (
    trimmed.startsWith("//") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("/*")
  );
}

/** Every raw docs link in the code (not in comments) of one source file. */
export function findRawDocsLinks({
  file,
  source,
}: {
  file: string;
  source: string;
}): RawDocsLink[] {
  if (HELPER_FILES.has(file)) return [];
  const found: RawDocsLink[] = [];
  for (const [index, line] of source.split("\n").entries()) {
    if (isCommentLine(line)) continue;
    if (RAW_DOCS_LINK.test(line)) {
      found.push({ file, line: index + 1, text: line.trim().slice(0, 140) });
    }
  }
  return found;
}

/** A page of the docs, with the headings its anchors can name. */
export interface DocsPage {
  slug: string;
  anchors: ReadonlySet<string>;
}

/**
 * The anchor Starlight (github-slugger) gives a heading: inline code marks and
 * punctuation removed, lower case, spaces to hyphens.
 */
export function headingAnchor({ heading }: { heading: string }): string {
  return heading
    .trim()
    .replace(/\{#[^}]+\}$/, "")
    .trim()
    .replaceAll("`", "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\s_-]/gu, "")
    .replaceAll(/\s/g, "-");
}

/** The anchors of a markdown page (`{#id}` overrides included, duplicates numbered). */
export function pageAnchors({ markdown }: { markdown: string }): Set<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  let inFence = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const marker = /^#{1,6}[ \t]/.exec(line);
    if (!marker) continue;
    // A closing run of `#` is part of the markdown heading syntax, not the text.
    const text = line.slice(marker[0].length).trim().replace(/[ \t]#+$/, "").trim();
    if (text.length === 0) continue;
    const explicit = /\{#([^}]+)\}$/.exec(text);
    const base = explicit ? explicit[1]! : headingAnchor({ heading: text });
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

/** A link with an anchor, as written at a call site. */
export interface AnchorUse {
  file: string;
  line: number;
  key: string;
  anchor: string;
}

/**
 * `docsPath({ slug: APP_DOC_SLUGS.key, anchor: "heading" })` (and `docsUrl`),
 * on one line or several.
 */
export function findAnchorUses({
  file,
  source,
}: {
  file: string;
  source: string;
}): AnchorUse[] {
  const uses: AnchorUse[] = [];
  const call =
    /docs(?:Path|Url)\(\{\s*slug:\s*APP_DOC_SLUGS\.(\w+)\s*,\s*anchor:\s*["']([^"']+)["']/g;
  for (const match of source.matchAll(call)) {
    uses.push({
      file,
      line: source.slice(0, match.index).split("\n").length,
      key: match[1]!,
      anchor: match[2]!,
    });
  }
  return uses;
}

/** A broken target. */
export interface BrokenTarget {
  where: string;
  problem: string;
}

/** Slugs of the registry whose page is missing, and anchors that name no heading. */
export function findBrokenTargets({
  slugs,
  anchorUses,
  pages,
}: {
  slugs: Readonly<Record<string, string>>;
  anchorUses: readonly AnchorUse[];
  pages: ReadonlyMap<string, DocsPage>;
}): BrokenTarget[] {
  const broken: BrokenTarget[] = [];
  for (const [key, slug] of Object.entries(slugs)) {
    if (!pages.has(slug)) {
      broken.push({
        where: `APP_DOC_SLUGS.${key}`,
        problem: `the docs have no page "${slug}"`,
      });
    }
  }
  for (const use of anchorUses) {
    const slug = slugs[use.key];
    const page = slug === undefined ? undefined : pages.get(slug);
    const where = `${use.file}:${use.line}`;
    if (slug === undefined) {
      broken.push({ where, problem: `APP_DOC_SLUGS.${use.key} does not exist` });
    } else if (page && !page.anchors.has(use.anchor)) {
      broken.push({
        where,
        problem: `page "${slug}" has no heading with the anchor "#${use.anchor}"`,
      });
    }
  }
  return broken;
}

/**
 * A published-site address written by a package that cannot use the helper:
 * its page (and anchor) must still exist.
 */
export function findStandaloneLinkTargets({
  file,
  source,
}: {
  file: string;
  source: string;
}): Array<{ file: string; line: number; slug: string; anchor?: string }> {
  const targets: Array<{ file: string; line: number; slug: string; anchor?: string }> = [];
  const url = /enyineer\.github\.io\/checkstack\/([a-z0-9\-/]+?)\/?(?:#([\w-]+))?(?=["'`\s)])/g;
  for (const match of source.matchAll(url)) {
    targets.push({
      file,
      line: source.slice(0, match.index).split("\n").length,
      slug: match[1]!,
      ...(match[2] === undefined ? {} : { anchor: match[2] }),
    });
  }
  return targets;
}
