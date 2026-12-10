#!/usr/bin/env bun
/**
 * Generates the extension catalog: a reference of every frontend slot
 * (`createSlot`) and backend extension point (`createExtensionPoint`) in the
 * monorepo, written as Starlight pages under
 * `docs/src/content/docs/developer-guide/reference/`.
 *
 * Because the pages are docs, `bun run generate:docs-index` folds them into the
 * AI assistant's docs index (`ai.searchDocs` / `ai.getDoc`). Run this generator
 * BEFORE `generate:docs-index`.
 *
 * Modes:
 *   - default: write the pages (and delete stale generated ones).
 *   - --check: regenerate in memory and diff against disk; exit 1 on drift.
 *
 * A definition without JSDoc fails the run with file:line, so the catalog
 * never has a blank description.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import {
  CATALOG_INDEX_PAGE,
  CATALOG_PAGE_DIR,
  CATALOG_PAGE_MAX_BYTES,
  extractCatalog,
  oversizedPages,
  renderCatalogPages,
  type CatalogSourceFile,
} from "./generate-extension-catalog.logic";

const ROOT = path.join(import.meta.dirname, "..");
const DOCS_ROOT = path.join(ROOT, "docs", "src", "content", "docs");
const CHECK_ONLY = process.argv.includes("--check");

const SOURCE_GLOBS = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];

function isCatalogSource({ file }: { file: string }): boolean {
  return !(
    file.endsWith(".d.ts") ||
    /\.(test|stories|it\.test)\.tsx?$/.test(file) ||
    file.includes("/generated/") ||
    file.includes("/node_modules/")
  );
}

async function loadSourceFiles(): Promise<CatalogSourceFile[]> {
  const packageNames = new Map<string, string>();
  const packageNameOf = (relativePath: string): string => {
    const [top, dir] = relativePath.split("/");
    const key = `${top}/${dir}`;
    const cached = packageNames.get(key);
    if (cached !== undefined) return cached;
    const manifest = JSON.parse(
      readFileSync(path.join(ROOT, key, "package.json"), "utf8"),
    ) as { name: string };
    packageNames.set(key, manifest.name);
    return manifest.name;
  };

  const files: CatalogSourceFile[] = [];
  for (const pattern of SOURCE_GLOBS) {
    for await (const relativePath of new Glob(pattern).scan(ROOT)) {
      const normalized = relativePath.replaceAll("\\", "/");
      if (!isCatalogSource({ file: normalized })) continue;
      files.push({
        path: normalized,
        packageName: packageNameOf(normalized),
        text: readFileSync(path.join(ROOT, normalized), "utf8"),
      });
    }
  }
  return files.toSorted((a, b) => a.path.localeCompare(b.path));
}

function listGeneratedPages(): string[] {
  const out: string[] = [];
  if (existsSync(path.join(DOCS_ROOT, CATALOG_INDEX_PAGE))) {
    out.push(CATALOG_INDEX_PAGE);
  }
  const dir = path.join(DOCS_ROOT, CATALOG_PAGE_DIR);
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      out.push(`${CATALOG_PAGE_DIR}/${name}`);
    }
  }
  return out.toSorted();
}

async function main(): Promise<void> {
  const { entries, problems } = extractCatalog({
    files: await loadSourceFiles(),
  });
  if (problems.length > 0) {
    console.error("Extension catalog cannot be generated:");
    for (const problem of problems) {
      console.error(`  ${problem.file}:${problem.line}  ${problem.message}`);
    }
    process.exit(1);
  }

  const pages = renderCatalogPages({ entries });
  const oversized = oversizedPages({ pages });
  if (oversized.length > 0) {
    console.error(
      `Extension catalog pages exceed ${CATALOG_PAGE_MAX_BYTES} bytes (the docs index would truncate them):`,
    );
    for (const page of oversized) {
      console.error(`  ${page.path}: ${page.bytes} bytes`);
    }
    process.exit(1);
  }

  if (CHECK_ONLY) {
    const stale: string[] = [];
    for (const [page, content] of pages) {
      const file = path.join(DOCS_ROOT, page);
      if (!existsSync(file) || readFileSync(file, "utf8") !== content) {
        stale.push(page);
      }
    }
    for (const page of listGeneratedPages()) {
      if (!pages.has(page)) stale.push(page);
    }
    if (stale.length > 0) {
      console.error(
        `Extension catalog is out of date (${stale.length} page(s)):\n  ${stale.join("\n  ")}\nRun \`bun run generate:extension-catalog\` and commit the result.`,
      );
      process.exit(1);
    }
    console.log(`Extension catalog is up to date (${entries.length} definitions).`);
    return;
  }

  for (const page of listGeneratedPages()) {
    if (!pages.has(page)) rmSync(path.join(DOCS_ROOT, page));
  }
  for (const [page, content] of pages) {
    const file = path.join(DOCS_ROOT, page);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  console.log(
    `Wrote ${pages.size} extension catalog pages (${entries.length} definitions).`,
  );
}

await main();
