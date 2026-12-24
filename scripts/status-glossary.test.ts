/**
 * Guard (UX critic M1, re-check M1): every status reads with ONE set of words.
 *
 * - A system's or a check's CURRENT status (a state) uses `STATUS_WORD` from
 *   `@checkstack/common` (Up, Degraded, Down, Maintenance, No data, Paused).
 * - ONE RUN (an event) uses `RESULT_VERDICT_WORD` (Passed, Degraded, Failed,
 *   Could not complete, Rule error), on every page that lists or opens runs.
 *
 * "Healthy" next to one glyph and "Up" next to the same glyph on another
 * page read as two different states; one run read "Unhealthy" in the Runs
 * list, "Failed" on its detail and "Down" on the check page.
 *
 * Checks:
 * - the label maps that name status values in filters and pickers are built
 *   from those two vocabularies;
 * - no frontend, `*-common` package or `@checkstack/ui` (health-check plugins
 *   included) hard-codes an "All systems healthy" headline or a "Healthy" /
 *   "Unhealthy" word.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { RESULT_VERDICT_WORD, STATUS_WORD } from "../core/common/src";
import { HEALTH_LABELS } from "../core/catalog-frontend/src/components/browse/catalogFacets.logic";
import { HEALTH_STATUS_LABELS } from "../core/automation-frontend/src/editor/select-options";
import {
  runStatusControl,
  runVerdictControl,
} from "../core/healthcheck-frontend/src/components/runFilters.logic";
import {
  checkStatusWord,
  runStatusWord,
} from "../core/healthcheck-frontend/src/components/healthcheckDisplay.logic";

const ROOT = path.resolve(import.meta.dir, "..");

function listSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "generated" || entry === ".tsbuild") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listSources(full, out);
    else if (/\.tsx?$/.test(entry) && !/\.(test|stories)\./.test(entry)) out.push(full);
  }
  return out;
}

/**
 * Every package whose text a user reads: frontends, `*-common`, the UI kit, and
 * the health-check backend, which words the lines of Home and of embeds.
 */
const uiSources = ["core", "plugins"].flatMap((group) =>
  readdirSync(path.join(ROOT, group))
    .filter((name) => /-(frontend|common)$/.test(name) || name === "ui" || name === "healthcheck-backend")
    .flatMap((name) => {
      const dir = path.join(ROOT, group, name, "src");
      try {
        return statSync(dir).isDirectory() ? listSources(dir) : [];
      } catch {
        return [];
      }
    }),
);

/** The source without comments: a comment may name the old words. */
function withoutComments(source: string): string {
  return source.replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/(^|[^:])\/\/.*$/gm, "$1");
}

const FORBIDDEN: ReadonlyArray<{ pattern: RegExp; use: string }> = [
  { pattern: /All systems healthy/, use: "All systems up" },
  {
    // A string or JSX text that starts with the word: "Healthy", `Unhealthy
    // after ...`, <span>Healthy</span>, "...; Unhealthy after 5".
    pattern: /(["'`>]\s*|; )(Healthy|Unhealthy)\b/,
    use: "STATUS_WORD (a state: Up / Down) or RESULT_VERDICT_WORD (a run: Passed / Failed)",
  },
  {
    // The same word inside a sentence: "a run is Unhealthy unless ...".
    pattern: /\b(is|and|or) Unhealthy\b|\bUnhealthy (at|after|from|unless)\b/,
    use: "STATUS_WORD.down (a state) or \"fails\" (a run)",
  },
  {
    pattern: /["'`>]\s*[Tt]ransport failure\b/,
    use: "RESULT_VERDICT_WORD.transportFailure (Could not complete)",
  },
  { pattern: /(?:last |Never )healthy(?: run)?[":`]|% healthy ·|\} healthy$/m, use: "RESULT_VERDICT_WORD.passed (a run passes or fails)" },
  { pattern: /<span>healthy<\/span>|\} healthy`/, use: "STATUS_WORD.up for the count of up systems" },
];

describe("status glossary", () => {
  it("builds the status filter and picker labels from STATUS_WORD", () => {
    expect(Object.values(HEALTH_LABELS)).toEqual([
      STATUS_WORD.up,
      STATUS_WORD.degraded,
      STATUS_WORD.down,
      STATUS_WORD.nodata,
    ]);
    expect(Object.values(HEALTH_STATUS_LABELS).map((option) => option.label)).toEqual([
      STATUS_WORD.up,
      STATUS_WORD.degraded,
      STATUS_WORD.down,
    ]);
  });

  it("labels every run with RESULT_VERDICT_WORD, a check with STATUS_WORD", () => {
    const verdicts = new Set(Object.values(RESULT_VERDICT_WORD));
    for (const control of [runVerdictControl, runStatusControl]) {
      for (const option of control.options ?? []) {
        expect(verdicts.has(option.label)).toBe(true);
      }
    }
    expect(runStatusWord({ status: "unhealthy" })).toBe(RESULT_VERDICT_WORD.failed);
    expect(checkStatusWord({ status: "unhealthy" })).toBe(STATUS_WORD.down);
  });

  it("hard-codes no second status vocabulary anywhere a user reads", () => {
    const offenders = uiSources.flatMap((file) => {
      const source = withoutComments(readFileSync(file, "utf8"));
      return FORBIDDEN.filter(({ pattern }) => pattern.test(source)).map(
        ({ use }) => `${path.relative(ROOT, file)}: use ${use}`,
      );
    });
    expect(offenders).toEqual([]);
  });
});
