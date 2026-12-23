/**
 * Docs link guard. The docs site is served under `/checkstack/`, and a link is
 * resolved against the page URL, not the markdown file, so:
 *
 * - A relative link (`../../core/x.ts`, `./other.md`) 404s on the site. Link a
 *   page by its slug (`/checkstack/<section>/<slug>/`) and source code by a
 *   GitHub URL pinned to `main`.
 * - A root link outside the base (`/plugins/x.ts`) 404s too.
 * - A `/checkstack/...` link must name a page, a file under `docs/public`, or
 *   a site the docs deploy assembles next to the pages (`_site/<dir>` in
 *   `.github/workflows/deploy-docs.yml`, e.g. Storybook).
 * - An anchor (`/checkstack/<slug>/#heading`, `#heading`) must name a heading of
 *   the page: a wrong one opens the page at the top, and no build step says so.
 * - A moved page keeps its old address (`docs/redirects.mjs`): the redirect must
 *   end at a page, and no page may take the old address again.
 *
 * See `.claude/rules/docs-style.md` (Cross-links).
 */
import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { movedPages } from "../docs/redirects.mjs";
import { pageAnchors } from "./check-docs-links.logic";

const ROOT = path.resolve(import.meta.dir, "..");
const CONTENT = path.join(ROOT, "docs/src/content/docs");
const PUBLIC = path.join(ROOT, "docs/public");
const BASE = "/checkstack/";
/**
 * Generated at build time from the pinned commit of the Backstage plugin repo
 * (scripts/sync-backstage-docs.ts, gitignored). When it has not been synced,
 * links into it cannot be resolved here; the sync validates them when it runs.
 */
const GENERATED_PREFIX = "developer-guide/integrations/backstage-plugin";
const DEPLOY_WORKFLOW = path.join(ROOT, ".github/workflows/deploy-docs.yml");

/** Sub-sites the docs deploy copies into the Pages artifact (`./_site/<dir>`). */
export function deployedSubsites({ workflow }: { workflow: string }): string[] {
  return [...new Set([...workflow.matchAll(/\.\/_site\/([\w-]+)/g)].map((m) => m[1]))];
}

/** Markdown and JSX link targets outside fenced code blocks and inline code. */
export function extractLinkTargets({ source }: { source: string }): string[] {
  const targets: string[] = [];
  let fenced = false;
  const lines = source.split("\n");
  // Frontmatter `link:` values (hero actions).
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    for (const line of lines.slice(1, end)) {
      const link = /^\s*(?:-\s+)?link:\s*(\S+)\s*$/.exec(line);
      if (link) targets.push(link[1]);
    }
  }
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const text = line.replaceAll(/`[^`]*`/g, "");
    for (const match of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      targets.push(match[1]);
    }
    for (const match of text.matchAll(/\bhref=["']([^"']+)["']/g)) {
      targets.push(match[1]);
    }
  }
  return targets;
}

/** The slug of a content file (`guide/index.md` -> `guide`). */
export function slugOf({ file }: { file: string }): string {
  const withoutExtension = file.replace(/\.mdx?$/, "");
  return withoutExtension === "index"
    ? ""
    : withoutExtension.replace(/\/index$/, "");
}

/** Why a link target is broken, or undefined when it is fine. */
export function linkProblem({
  target,
  slugs,
  publicFileExists,
  subsites = [],
  page = "",
  anchorsOf,
}: {
  target: string;
  slugs: ReadonlySet<string>;
  publicFileExists: (relative: string) => boolean;
  subsites?: readonly string[];
  /** Slug of the page the link is on, for a bare `#anchor`. */
  page?: string;
  /** The heading anchors of a page. */
  anchorsOf?: ReadonlyMap<string, ReadonlySet<string>>;
}): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return undefined;
  const anchor = /#(.+)$/.exec(target)?.[1];
  const anchorProblem = (slug: string) =>
    anchor !== undefined && anchorsOf?.get(slug)?.has(decodeURIComponent(anchor)) === false
      ? `page "${slug}" has no heading with the anchor "#${anchor}"`
      : undefined;
  if (target.startsWith("#")) return anchorProblem(page);
  if (!target.startsWith("/")) {
    return "relative link (resolves against the page URL); use a /checkstack/ slug or a GitHub URL pinned to main";
  }
  if (!target.startsWith(BASE) && target !== "/checkstack") {
    return "root link outside the /checkstack/ base";
  }
  const rest = target.slice(BASE.length).replace(/[?#].*$/, "");
  const slug = rest.replace(/\/+$/, "");
  if (slugs.has(slug)) return anchorProblem(slug);
  if (subsites.includes(slug.split("/")[0])) return undefined;
  if (rest !== "" && publicFileExists(rest)) return undefined;
  return `no docs page "${slug}"`;
}

function loadDocs(): { file: string; source: string }[] {
  return [...new Glob("**/*.{md,mdx}").scanSync({ cwd: CONTENT })]
    .toSorted()
    .map((file) => ({ file, source: readFileSync(path.join(CONTENT, file), "utf8") }));
}

describe("docs links", () => {
  it("every link is a resolvable /checkstack/ slug or an absolute URL", () => {
    const docs = loadDocs();
    const slugs = new Set(docs.map(({ file }) => slugOf({ file })));
    const anchorsOf = new Map(
      docs.map(({ file, source }) => [
        slugOf({ file }),
        // "_top" is the anchor Starlight gives the page title.
        pageAnchors({ markdown: source }).add("_top"),
      ]),
    );
    const publicFileExists = (relative: string) =>
      existsSync(path.join(PUBLIC, relative));
    const subsites = deployedSubsites({ workflow: readFileSync(DEPLOY_WORKFLOW, "utf8") });
    const generatedSynced = existsSync(path.join(CONTENT, GENERATED_PREFIX));
    const broken: string[] = [];
    for (const { file, source } of docs) {
      for (const target of extractLinkTargets({ source })) {
        if (
          !generatedSynced &&
          target.toLowerCase().startsWith(`${BASE}${GENERATED_PREFIX}`)
        ) {
          continue;
        }
        const problem = linkProblem({
          target,
          slugs,
          publicFileExists,
          subsites,
          page: slugOf({ file }),
          anchorsOf,
        });
        if (problem) broken.push(`${file}: ${target} (${problem})`);
      }
    }
    expect(broken).toEqual([]);
  });

  it("every moved page redirects to a page", () => {
    const slugs = new Set(loadDocs().map(({ file }) => slugOf({ file })));
    const moved = Object.entries(movedPages);
    expect(moved.filter(([, to]) => !slugs.has(to))).toEqual([]);
    expect(moved.filter(([from]) => slugs.has(from))).toEqual([]);
  });

  it("recognises the patterns", () => {
    const slugs = new Set(["", "guide/intro"]);
    const check = (target: string) =>
      linkProblem({
        target,
        slugs,
        publicFileExists: (file) => file === "examples/a.yml",
        subsites: ["storybook"],
        page: "guide/other",
        anchorsOf: new Map([
          ["guide/intro", new Set(["setup"])],
          ["guide/other", new Set(["anchor"])],
        ]),
      });
    expect(check("/checkstack/guide/intro/")).toBeUndefined();
    expect(check("/checkstack/guide/intro/#setup")).toBeUndefined();
    expect(check("/checkstack/")).toBeUndefined();
    expect(check("/checkstack/examples/a.yml")).toBeUndefined();
    expect(check("/checkstack/storybook/")).toBeUndefined();
    expect(check("https://github.com/enyineer/checkstack/blob/main/x.ts")).toBeUndefined();
    expect(check("#anchor")).toBeUndefined();
    expect(check("#gone")).toContain('no heading with the anchor "#gone"');
    expect(check("/checkstack/guide/intro/#gone")).toContain("no heading with the anchor");
    expect(check("../../core/x.ts")).toContain("relative link");
    expect(check("./intro.md")).toContain("relative link");
    expect(check("/plugins/x.ts")).toContain("outside the /checkstack/ base");
    expect(check("/checkstack/guide/missing/")).toContain("no docs page");
    expect(
      extractLinkTargets({
        source: [
          "---",
          "hero:",
          "  actions:",
          "    - link: /checkstack/hero/",
          "---",
          "See [a](/checkstack/a/) and `[b](./b.md)`.",
          "```md",
          "[c](./c.md)",
          "```",
          '<LinkCard href="/checkstack/d/" />',
        ].join("\n"),
      }),
    ).toEqual(["/checkstack/hero/", "/checkstack/a/", "/checkstack/d/"]);
    expect(
      deployedSubsites({ workflow: "mkdir -p ./_site/storybook\ncp -R x ./_site/storybook/" }),
    ).toEqual(["storybook"]);
    expect(slugOf({ file: "index.mdx" })).toBe("");
    expect(slugOf({ file: "guide/index.md" })).toBe("guide");
    expect(slugOf({ file: "guide/intro.md" })).toBe("guide/intro");
  });
});
