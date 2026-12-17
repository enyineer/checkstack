#!/usr/bin/env bun
/**
 * Pulls the Backstage plugin documentation into the docs site.
 *
 * The pages live in `enyineer/checkstack-backstage` (folder `docs/`). This
 * script downloads that repository at the commit pinned in
 * `docs/backstage-docs.lock.json`, extracts `docs/*.md|*.mdx`, validates every
 * page and writes them to the generated, gitignored folder
 * `docs/src/content/docs/developer-guide/integrations/backstage-plugin/`.
 *
 * - `CHECKSTACK_BACKSTAGE_DOCS_DIR=/abs/folder` copies from a local folder
 *   instead of downloading (local development and tests).
 * - Extracted files are cached per sha in `docs/.cache/backstage-docs/<sha>/`
 *   so repeated and offline builds at the same pin do not download again.
 *
 * Run by the docs `prebuild` / `predev` scripts and by
 * `generate:docs-index[:check]`. Logic: `sync-backstage-docs.logic.ts`.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { extractErrorMessage } from "../core/common/src/error-utils.ts";
import {
  DESTINATION_SLUG,
  DOCS_DIR_ENV,
  LOCK_FILE,
  archiveUrl,
  entryFileName,
  parseLock,
  selectDocsEntries,
  slugOfFile,
  validatePages,
  type BackstageDocsLock,
} from "./sync-backstage-docs.logic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const CONTENT = path.join(ROOT, "docs", "src", "content", "docs");
const PUBLIC = path.join(ROOT, "docs", "public");
const DESTINATION = path.join(CONTENT, DESTINATION_SLUG);
const CACHE_ROOT = path.join(ROOT, "docs", ".cache", "backstage-docs");

const PAGE_FILE = /^[\w.-]+\.mdx?$/;

/** Reads the flat `.md`/`.mdx` files of a folder into a name -> content map. */
function readPagesFrom({ dir }: { dir: string }): Map<string, string> {
  const pages = new Map<string, string>();
  for (const name of readdirSync(dir).toSorted()) {
    if (!PAGE_FILE.test(name)) continue;
    const file = path.join(dir, name);
    if (!lstatSync(file).isFile()) continue;
    pages.set(name, readFileSync(file, "utf8"));
  }
  return pages;
}

function run({ cmd }: { cmd: string[] }): { ok: boolean; stdout: string; stderr: string } {
  const proc = Bun.spawnSync({ cmd, stdout: "pipe", stderr: "pipe" });
  return {
    ok: proc.exitCode === 0,
    stdout: proc.stdout.toString(),
    stderr: proc.stderr.toString(),
  };
}

/** Downloads the pinned archive and extracts its docs into the sha cache. */
async function downloadIntoCache({
  lock,
  cacheDir,
}: {
  lock: BackstageDocsLock;
  cacheDir: string;
}): Promise<void> {
  const work = mkdtempSync(path.join(tmpdir(), "backstage-docs-"));
  try {
    const url = archiveUrl({ lock });
    const response = await fetch(url, { redirect: "follow" });
    if (!response.ok) {
      throw new Error(`GET ${url} returned HTTP ${response.status}`);
    }
    const archive = path.join(work, "repo.tar.gz");
    writeFileSync(archive, new Uint8Array(await response.arrayBuffer()));

    const listing = run({ cmd: ["tar", "-tzf", archive] });
    if (!listing.ok) throw new Error(`tar could not read the archive: ${listing.stderr.trim()}`);
    const entries = selectDocsEntries({ entries: listing.stdout.split("\n").filter(Boolean) });
    if (entries.length === 0) {
      throw new Error(`the archive has no docs/*.md or docs/*.mdx files at ${lock.ref}`);
    }

    const extracted = path.join(work, "extracted");
    mkdirSync(extracted);
    const extract = run({ cmd: ["tar", "-xzf", archive, "-C", extracted, ...entries] });
    if (!extract.ok) throw new Error(`tar extraction failed: ${extract.stderr.trim()}`);

    const staged = path.join(work, "staged");
    mkdirSync(staged);
    for (const entry of entries) {
      const source = path.join(extracted, entry);
      // A symlink member would let the archive read arbitrary local files.
      if (!lstatSync(source).isFile()) {
        throw new Error(`archive member ${entry} is not a regular file`);
      }
      writeFileSync(path.join(staged, entryFileName({ entry })), readFileSync(source));
    }
    writeFileSync(path.join(staged, ".complete"), `${lock.ref}\n`);

    mkdirSync(path.dirname(cacheDir), { recursive: true });
    rmSync(cacheDir, { recursive: true, force: true });
    renameSync(staged, cacheDir);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function loadPages({ lock }: { lock: BackstageDocsLock }): Promise<{
  pages: Map<string, string>;
  origin: string;
}> {
  const override = process.env[DOCS_DIR_ENV];
  if (override) {
    if (!path.isAbsolute(override) || !existsSync(override)) {
      throw new Error(`${DOCS_DIR_ENV} must be an existing absolute folder, got "${override}"`);
    }
    return { pages: readPagesFrom({ dir: override }), origin: `${DOCS_DIR_ENV}=${override}` };
  }

  const cacheDir = path.join(CACHE_ROOT, lock.ref);
  if (!existsSync(path.join(cacheDir, ".complete"))) {
    try {
      await downloadIntoCache({ lock, cacheDir });
    } catch (error) {
      throw new Error(
        `Could not fetch the Backstage plugin docs at ${lock.repository}@${lock.ref} ` +
          `(${extractErrorMessage(error, String(error))}).\n` +
          `Check that the sha in ${LOCK_FILE} is a real commit of ${lock.repository}, or set ` +
          `${DOCS_DIR_ENV}=/abs/path/to/docs to copy from a local checkout instead.`,
      );
    }
  }
  return {
    pages: readPagesFrom({ dir: cacheDir }),
    origin: `${lock.repository}@${lock.ref.slice(0, 12)}`,
  };
}

/** Slugs of the hand-authored docs; the generated folder is excluded. */
function existingSlugs(): Set<string> {
  const slugs = new Set<string>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (abs === DESTINATION) continue;
      if (entry.isDirectory()) walk(abs);
      else if (/\.mdx?$/.test(entry.name)) {
        slugs.add(slugOfFile({ file: path.relative(CONTENT, abs).split(path.sep).join("/") }));
      }
    }
  };
  walk(CONTENT);
  return slugs;
}

async function main(): Promise<void> {
  const lock = parseLock({ raw: readFileSync(path.join(ROOT, LOCK_FILE), "utf8") });
  const { pages, origin } = await loadPages({ lock });

  const problems = validatePages({
    pages,
    existingSlugs: existingSlugs(),
    publicFileExists: (relative) => existsSync(path.join(PUBLIC, relative)),
  });
  if (problems.length > 0) {
    console.error(`Backstage plugin docs from ${origin} are invalid:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }

  rmSync(DESTINATION, { recursive: true, force: true });
  mkdirSync(DESTINATION, { recursive: true });
  for (const [name, content] of pages) {
    writeFileSync(path.join(DESTINATION, name), content);
  }
  console.log(
    `Synced ${pages.size} Backstage plugin docs page(s) from ${origin} to ${path.relative(ROOT, DESTINATION)}/`,
  );
}

if (import.meta.main) {
  try {
    await main();
  } catch (error: unknown) {
    console.error(extractErrorMessage(error, String(error)));
    process.exit(1);
  }
}
