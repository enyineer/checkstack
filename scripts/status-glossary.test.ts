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
import { uiTextsIn } from "./ui-text.logic";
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

/** Every source file that can hold a text of the product. */
const allSources = ["core", "plugins"].flatMap((group) =>
  readdirSync(path.join(ROOT, group))
    .filter((name) => !/^(e2e|screenshots|scripts|sdk|test-|dev-)/.test(name))
    .flatMap((name) => {
      const dir = path.join(ROOT, group, name, "src");
      try {
        return statSync(dir).isDirectory() ? listSources(dir) : [];
      } catch {
        return [];
      }
    }),
);

/** The words as such; `unhealthy.minFailureCount` and `"healthy"` are API names. */
const OLD_STATE_WORD = /(?<![\w./`-])(?:un)?healthy(?![\w/`-]|\.\w)/i;

/** Texts that only a model or a machine reads. They name the values of the API. */
const NOT_FOR_PEOPLE: ReadonlyArray<{ files: RegExp; reason: string }> = [
  { files: /\/src\/ai\/|\/guidance\.ts$/, reason: "Guidance and tool errors for an AI model." },
  {
    files: /^core\/ai-backend\/src\/(chat\/system-prompt|builtin-skills\/index)\.ts$/,
    reason: "Prompts for an AI model.",
  },
  {
    files: /^core\/ai-backend\/src\/call-assistant\/languages\.ts$/,
    reason: "Prompts for an AI model, which name the stored status values.",
  },
  { files: /^core\/healthcheck-backend\/src\/heartbeat\.ts$/, reason: "SQL over the stored values." },
  { files: /^core\/slo-common\/src\/slo-objectives-frame\.ts$/, reason: "The status VALUES of a chart frame." },
  { files: /^core\/automation-common\/src\/variable-scope\.ts$/, reason: "A type for the script editor." },
];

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

  // "Healthy" is the stored value; people read Up and Down (a state) or Passed
  // and Failed (a run). Reads every sentence of the product, so a notification
  // body or a returned text counts, not only a `label`.
  it("says healthy or unhealthy in no sentence", () => {
    const offenders = allSources.flatMap((file) => {
      const relative = path.relative(ROOT, file);
      if (NOT_FOR_PEOPLE.some(({ files }) => files.test(relative))) return [];
      return uiTextsIn({ file, source: readFileSync(file, "utf8"), everySentence: true })
        .filter(({ text }) => OLD_STATE_WORD.test(text))
        .map(({ line, text }) => `${relative}:${line} ${text}`);
    });
    expect(offenders).toEqual([]);
  });

  it("finds the old words in a returned sentence and in a map of words", () => {
    const found = (source: string) =>
      uiTextsIn({ file: "x.ts", source, everySentence: true }).filter(({ text }) =>
        OLD_STATE_WORD.test(text),
      ).length;
    expect(found("const title = () => `Check ${name} is healthy again.`;")).toBe(1);
    expect(found('const label = { conditionLabel: "System is unhealthy" };')).toBeGreaterThan(0);
    expect(found('if (status === "healthy") run();')).toBe(0);
    expect(found('const a = show && status !== "healthy";')).toBe(0);
  });

  it("maps no status value to its own old word", () => {
    const offenders = allSources
      .filter((file) => /\b(?:un)?healthy:\s*["'`](?:un)?healthy["'`]/i.test(withoutComments(readFileSync(file, "utf8"))))
      .map((file) => path.relative(ROOT, file))
      .filter((file) => !NOT_FOR_PEOPLE.some(({ files }) => files.test(file)));
    expect(offenders).toEqual([]);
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
