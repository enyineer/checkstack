#!/usr/bin/env bun
/**
 * Docs UI-location guard. Scans `docs/src/content/docs/**` for the places the
 * docs say WHERE something is in the app - app URL paths (`` `/incident/config` ``,
 * `http://localhost:3000/...`) and bold breadcrumbs (`**Settings > Integrations**`)
 * - and validates them against the app's route data (see
 * check-docs-ui-paths.logic.ts).
 *
 * Route data comes from a pluggable source. Today that is the
 * `createRoutes(...)` declarations in `core/*-common/src/routes.ts` and
 * `plugins/*-common/src/routes.ts`, plus `scripts/docs-ui-paths.extra-routes.json`
 * for app routes that are not declared with createRoutes (the shell's own pages,
 * public pages). When the IA tree (Porcelain P3) lands, add an IA-backed
 * RouteSource / LabelSource and breadcrumbs are validated too.
 *
 * Report-only by default (exit 0, prints findings); `--strict` fails on unknown
 * locations. CI runs it in report-only mode until the docs are migrated to the
 * new IA (plan section 1.11).
 *
 * Run: `bun run check:docs-ui-paths` (or `-- --strict`).
 */

import path from "node:path";
import { Glob } from "bun";
import { z } from "zod";
import {
  extractMentions,
  formatReport,
  parseCreateRoutes,
  validatePaths,
  validatePhrases,
  type LabelSource,
  type PathMention,
  type PhraseMention,
  type RoutePattern,
  type RouteSource,
} from "./check-docs-ui-paths.logic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const DOCS_DIR = path.join(ROOT, "docs", "src", "content", "docs");
const EXTRA_ROUTES_PATH = path.join(
  ROOT,
  "scripts",
  "docs-ui-paths.extra-routes.json",
);

const extraRoutesSchema = z.object({
  $comment: z.string().optional(),
  routes: z.array(z.string().startsWith("/")),
});

/** Route patterns parsed from every plugin's `createRoutes(...)` declaration. */
export const createRoutesSource: RouteSource = {
  name: "createRoutes definitions",
  async load(): Promise<RoutePattern[]> {
    const patterns: RoutePattern[] = [];
    for (const pattern of [
      "core/*-common/src/routes.ts",
      "plugins/*-common/src/routes.ts",
    ]) {
      for await (const relative of new Glob(pattern).scan({ cwd: ROOT })) {
        const text = await Bun.file(path.join(ROOT, relative)).text();
        patterns.push(...parseCreateRoutes({ file: relative, text }));
      }
    }
    const extraFile = Bun.file(EXTRA_ROUTES_PATH);
    if (await extraFile.exists()) {
      const extra = extraRoutesSchema.parse(await extraFile.json());
      for (const route of extra.routes) {
        patterns.push({
          path: route,
          source: path.relative(ROOT, EXTRA_ROUTES_PATH),
        });
      }
    }
    return patterns;
  },
};

/**
 * Label sources for breadcrumbs. Empty until the IA tree exists; an IA-backed
 * source returns every node's breadcrumb (e.g. ["Settings", "Integrations"]).
 */
const LABEL_SOURCES: LabelSource[] = [];

function sortMentions<T extends { file: string; line: number }>(list: T[]): T[] {
  return list.toSorted(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
  );
}

async function main(): Promise<void> {
  const strict = process.argv.includes("--strict");
  const routeSource = createRoutesSource;
  const labelSource = LABEL_SOURCES[0];

  const pathMentions: PathMention[] = [];
  const phraseMentions: PhraseMention[] = [];
  for await (const relative of new Glob("**/*.{md,mdx}").scan({
    cwd: DOCS_DIR,
  })) {
    const absolute = path.join(DOCS_DIR, relative);
    const { paths, phrases } = extractMentions({
      file: path.relative(ROOT, absolute),
      text: await Bun.file(absolute).text(),
    });
    pathMentions.push(...paths);
    phraseMentions.push(...phrases);
  }
  const sortedPaths = sortMentions(pathMentions);
  const sortedPhrases = sortMentions(phraseMentions);

  const patterns = await routeSource.load();
  const pathResult = validatePaths({ mentions: sortedPaths, patterns });
  const phraseProblems = labelSource
    ? validatePhrases({
        mentions: sortedPhrases,
        labels: await labelSource.load(),
      })
    : undefined;

  const lines = formatReport({
    pathResult,
    phrases: sortedPhrases,
    phraseProblems,
    labelSourceName: labelSource?.name,
    routeSourceName: routeSource.name,
    strict,
  });
  const failed =
    strict &&
    (pathResult.problems.length > 0 || (phraseProblems?.length ?? 0) > 0);
  for (const line of lines) (failed ? console.error : console.log)(line);
  if (failed) process.exit(1);
}

if (import.meta.main) {
  await main();
}
