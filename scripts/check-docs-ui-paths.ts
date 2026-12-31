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
 * redirects, `ia` placement), plus the landing path of every level-1 IA node
 * (`IA_LEVEL1` / `IA_SETTINGS` in core/common/src/ia.ts, e.g. the shell's
 * root `/`). There is no hand-kept route list. Breadcrumb phrases are validated against the IA tree labels derived
 * from the same routes.
 *
 * Fails (exit 1) on any unknown location; there is no report-only mode. A
 * path that is a `legacy` entry or function redirect is reported as
 * "legacy, redirects to X" and is not a failure.
 *
 * Run: `bun run check:docs-ui-paths`.
 */

import path from "node:path";
import { Glob } from "bun";
import { IA_LEVEL1, IA_SETTINGS } from "../core/common/src/ia.ts";
import {
  collectRouteModel,
  extractMentions,
  extractSourcePhrases,
  formatReport,
  validatePaths,
  validatePhrases,
  validateSourcePhrases,
  type PathMention,
  type PhraseMention,
  type RouteModel,
} from "./check-docs-ui-paths.logic.ts";
import { DESTINATION_SLUG } from "./sync-backstage-docs.logic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const DOCS_DIR = path.join(ROOT, "docs", "src", "content", "docs");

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
  for (const node of [...IA_LEVEL1, IA_SETTINGS]) {
    model.patterns.push({ path: node.landing, source: "core/common/src/ia.ts" });
  }
  return model;
}

function sortMentions<T extends { file: string; line: number }>(list: T[]): T[] {
  return list.toSorted(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
  );
}

async function main(): Promise<void> {
  const routeSourceName = "createRoutes exports";
  const labelSourceName = "IA tree labels";

  const pathMentions: PathMention[] = [];
  const phraseMentions: PhraseMention[] = [];
  for await (const relative of new Glob("**/*.{md,mdx}").scan({
    cwd: DOCS_DIR,
  })) {
    // Generated from the Backstage plugin repo (sync-backstage-docs.ts): its
    // paths are Backstage app routes, not Checkstack ones.
    if (relative.startsWith(`${DESTINATION_SLUG}/`)) continue;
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
  });
  // UI locations stated in source text (API descriptions, AI guidance,
  // messages): the app tells readers where things are, so the same check runs.
  const sourcePhrases: PhraseMention[] = [];
  for (const pattern of ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"]) {
    for await (const relative of new Glob(pattern).scan({ cwd: ROOT })) {
      if (/\.test\.tsx?$|\/generated\//.test(relative)) continue;
      sourcePhrases.push(
        ...extractSourcePhrases({
          file: relative,
          text: await Bun.file(path.join(ROOT, relative)).text(),
        }),
      );
    }
  }
  const sourceProblems = validateSourcePhrases({
    mentions: sortMentions(sourcePhrases),
    labels: model.breadcrumbs,
  });
  lines.push(
    `UI locations in source text: ${sourcePhrases.length} found, ${sourceProblems.length} unknown.`,
  );
  for (const { mention } of sourceProblems) {
    lines.push(`  ${mention.file}:${mention.line}  "${mention.raw}" is not a real settings trail`);
  }

  const failed =
    sourceProblems.length > 0 ||
    pathResult.problems.length > 0 ||
    pathResult.legacyHits.length > 0 ||
    (phraseProblems?.length ?? 0) > 0;
  for (const line of lines) (failed ? console.error : console.log)(line);
  if (failed) process.exit(1);
}

if (import.meta.main) {
  await main();
}
