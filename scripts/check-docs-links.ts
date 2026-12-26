#!/usr/bin/env bun
/**
 * Docs-link guard. Fails when a link from the app to the docs is built anywhere
 * but `docsPath` / `docsUrl` (`core/common/src/docs-links.ts`), or points at a
 * page or heading the docs do not have. See `check-docs-links.logic.ts`.
 *
 * Run: `bun run check:docs-links`.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { APP_DOC_SLUGS } from "../core/common/src/docs-links.ts";
import {
  STANDALONE_PACKAGES,
  findAnchorUses,
  findBrokenTargets,
  findRawDocsLinks,
  findStandaloneLinkTargets,
  pageAnchors,
  type AnchorUse,
  type BrokenTarget,
  type DocsPage,
  type RawDocsLink,
} from "./check-docs-links.logic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const DOCS_DIR = path.join(ROOT, "docs", "src", "content", "docs");

/** Application source: tests and generated files do not make links. */
const SOURCE_GLOBS = [
  "core/*/src/**/*.{ts,tsx,mjs}",
  "core/*/stories/**/*.{ts,tsx}",
  "plugins/*/src/**/*.{ts,tsx,mjs}",
];

function isApplicationSource(file: string): boolean {
  return (
    !/\.(test|spec|it\.test)\.[tj]sx?$/.test(file) &&
    !file.includes("/generated/") &&
    !file.includes("/node_modules/") &&
    !file.startsWith("core/e2e/") &&
    !file.startsWith("core/screenshots/")
  );
}

async function loadPage({ slug }: { slug: string }): Promise<DocsPage | undefined> {
  for (const candidate of [`${slug}.md`, `${slug}.mdx`, `${slug}/index.md`, `${slug}/index.mdx`]) {
    const file = path.join(DOCS_DIR, candidate);
    if (existsSync(file)) {
      return { slug, anchors: pageAnchors({ markdown: await Bun.file(file).text() }) };
    }
  }
  return undefined;
}

async function main(): Promise<void> {
  const raw: RawDocsLink[] = [];
  const anchorUses: AnchorUse[] = [];
  const standaloneSlugs = new Set<string>();
  const standalone: Array<{ file: string; line: number; slug: string; anchor?: string }> = [];

  for (const pattern of SOURCE_GLOBS) {
    for await (const file of new Glob(pattern).scan({ cwd: ROOT })) {
      if (!isApplicationSource(file)) continue;
      const source = await Bun.file(path.join(ROOT, file)).text();
      anchorUses.push(...findAnchorUses({ file, source }));
      if (STANDALONE_PACKAGES.some((prefix) => file.startsWith(prefix))) {
        for (const target of findStandaloneLinkTargets({ file, source })) {
          standalone.push(target);
          standaloneSlugs.add(target.slug);
        }
        continue;
      }
      raw.push(...findRawDocsLinks({ file, source }));
    }
  }

  const pages = new Map<string, DocsPage>();
  for (const slug of [...Object.values(APP_DOC_SLUGS), ...standaloneSlugs]) {
    const page = await loadPage({ slug });
    if (page) pages.set(slug, page);
  }

  const broken: BrokenTarget[] = findBrokenTargets({
    slugs: APP_DOC_SLUGS,
    anchorUses,
    pages,
  });
  for (const target of standalone) {
    const page = pages.get(target.slug);
    const where = `${target.file}:${target.line}`;
    if (!page) {
      broken.push({ where, problem: `the docs have no page "${target.slug}"` });
    } else if (target.anchor !== undefined && !page.anchors.has(target.anchor)) {
      broken.push({ where, problem: `page "${target.slug}" has no heading "#${target.anchor}"` });
    }
  }

  if (raw.length === 0 && broken.length === 0) {
    console.log(
      `Docs links OK: ${Object.keys(APP_DOC_SLUGS).length} pages, ${anchorUses.length} anchors, ${standalone.length} standalone links.`,
    );
    return;
  }
  for (const link of raw) {
    console.error(
      `${link.file}:${link.line}: a docs link written by hand: ${link.text}\n  Build it with docsPath({ slug: APP_DOC_SLUGS.<page> }) (in the app) or docsUrl(...) (outside it) from @checkstack/common.`,
    );
  }
  for (const item of broken) console.error(`${item.where}: ${item.problem}`);
  process.exit(1);
}

await main();
