#!/usr/bin/env bun
/**
 * Docs UI-location guard. Scans `docs/src/content/docs/**` for the places the
 * docs say WHERE something is in the app - app URL paths (`` `/settings/secrets` ``,
 * `http://localhost:3000/...`) and bold breadcrumbs (`**Settings > Integrations**`)
 * - and validates them against the app's route data (see
 * check-docs-ui-paths.logic.ts).
 *
 * Route data is read from the REAL `createRoutes(...)` exports of
 * `core/*-common/src/routes.ts` and `plugins/*-common/src/routes.ts`
 * (canonical paths with the plugin mount applied, `legacy` paths, function
 * redirects, `ia` placement), plus `scripts/docs-ui-paths.extra-routes.json`
 * for app routes that are not declared with createRoutes (the shell's own
 * pages). Breadcrumb phrases are validated against the IA tree labels derived
 * from the same routes.
 *
 * Report-only by default (exit 0, prints findings); `--strict` fails on
 * unknown locations. A path that is a `legacy` entry or function redirect is
 * reported as "legacy, redirects to X" and is not a failure.
 *
 * Run: `bun run check:docs-ui-paths` (or `-- --strict`).
 */

import path from "node:path";
import { Glob } from "bun";
import { z } from "zod";
import {
  collectRouteModel,
  extractMentions,
  formatReport,
  validatePaths,
  validatePhrases,
  type PathMention,
  type PhraseMention,
  type RouteModel,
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

/** The route model built from every `*-common/src/routes.ts` module's exports. */
async function loadRouteModel(): Promise<RouteModel> {
  const modules: { file: string; exports: Record<string, unknown> }[] = [];
  for (const pattern of [
    "core/*-common/src/routes.ts",
    "plugins/*-common/src/routes.ts",
    // Settings section contributions to another plugin's page.
    "core/*-common/src/settings.ts",
    "plugins/*-common/src/settings.ts",
  ]) {
    for await (const relative of new Glob(pattern).scan({ cwd: ROOT })) {
      modules.push({
        file: relative,
        exports: await import(path.join(ROOT, relative)),
      });
    }
  }
  const model = collectRouteModel({ modules });
  const extraFile = Bun.file(EXTRA_ROUTES_PATH);
  if (await extraFile.exists()) {
    const extra = extraRoutesSchema.parse(await extraFile.json());
    for (const route of extra.routes) {
      model.patterns.push({
        path: route,
        source: path.relative(ROOT, EXTRA_ROUTES_PATH),
      });
    }
  }
  return model;
}

function sortMentions<T extends { file: string; line: number }>(list: T[]): T[] {
  return list.toSorted(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
  );
}

async function main(): Promise<void> {
  const strict = process.argv.includes("--strict");
  const routeSourceName = "createRoutes exports";
  const labelSourceName = "IA tree labels";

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

  const model = await loadRouteModel();
  const pathResult = validatePaths({
    mentions: sortedPaths,
    patterns: model.patterns,
    legacy: model.legacy,
  });
  const phraseProblems = validatePhrases({
    mentions: sortedPhrases,
    labels: model.breadcrumbs,
  });

  const lines = formatReport({
    pathResult,
    phrases: sortedPhrases,
    phraseProblems,
    labelSourceName,
    routeSourceName,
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
