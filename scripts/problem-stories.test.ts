import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { resolveStoredText } from "../core/common/src/index";
import { diffStories, normalizeStory, type ProblemStoryInput } from "../core/problems-common/src/index";
import { problemStoryCases } from "./problem-story-cases";

/**
 * Guards for what every kind of problem says about itself:
 *
 * - a story whose numbers got worse is never called unchanged (a queue problem
 *   once read "unchanged since it opened" above "640 jobs, now 1870 jobs");
 * - a number, a time or a length of time is stored with its type, so the browser
 *   can write it for the viewer (a satellite once showed a raw UTC time);
 * - the story of the end does not speak as if the trouble went on.
 */

const ROOT = join(import.meta.dir, "..");

const factsOf = (story: ProblemStoryInput) =>
  story.findings.flatMap((group) => group.items).flatMap((item) => item.facts);

/** Text that is really a measure: "786 s", "1,240", "99.5%", "+86", "2026-06-01 04:28 UTC". */
const MEASURE_AS_TEXT = /^[+-]?\d[\d.,]*\s?(?:[a-z%/]{0,12})$|^\d{4}-\d{2}-\d{2}[ T]/i;

/** Text facts that look like a number but are a name or a code. */
const CODE_FIELDS = new Set(["Status code", "Installed version"]);

/** Words that say the trouble goes on. */
const STILL_GOING =
  /\b(?:is|are) (?:failing|down|drifting|not running|offline|piling up)\b|\bkeeps? failing\b|\bfailed\b|\bpiling up\b|\btoo many\b|\btrending\b|\bstopped\b/i;

describe("what every kind of problem says about itself", () => {
  it("has a case for every story builder of the monorepo", async () => {
    const builders = new Set<string>();
    for (const pattern of ["core/*-backend/src/**/*.ts", "plugins/*-backend/src/**/*.ts"]) {
      for await (const path of new Glob(pattern).scan({ cwd: ROOT })) {
        if (path.includes(".test.") || path.includes("node_modules")) continue;
        const source = readFileSync(join(ROOT, path), "utf8");
        for (const match of source.matchAll(
          /export function (\w+)\((?:(?!\nexport )[\s\S])*?\): ProblemStoryInput \{/g,
        )) {
          builders.add(match[1]!);
        }
      }
    }
    expect(builders.size).toBeGreaterThanOrEqual(15);
    expect([...builders].toSorted()).toEqual(
      problemStoryCases.map(({ builder }) => builder).toSorted(),
    );
  });

  for (const { kind, open, worse, ended } of problemStoryCases) {
    if (worse) {
      it(`${kind}: never says "unchanged" or "better" when its numbers got worse`, () => {
        const { trend, groups } = diffStories({
          atOpen: normalizeStory({ story: open }),
          later: normalizeStory({ story: worse }),
        });
        const moved = groups.flatMap((g) => g.items).flatMap((i) => i.facts);
        expect(
          moved.some((fact) => fact.changed) || factsOf(worse).length !== factsOf(open).length,
        ).toBe(true);
        expect(["worse", undefined]).toContain(trend);
      });
    }

    it(`${kind}: stores its measured values with their type`, () => {
      const offenders = [open, worse, ended]
        .flatMap((story) => (story ? factsOf(story) : []))
        .filter((fact) => typeof fact.value === "string" && MEASURE_AS_TEXT.test(fact.value))
        .map((fact) => `${resolveStoredText(fact.field)}: ${String(fact.value)}`)
        .filter((line) => !CODE_FIELDS.has(line.split(":")[0]!));
      expect(offenders).toEqual([]);
    });

    it(`${kind}: puts names in “ ”, the quotes of the rest of the product`, () => {
      for (const story of [open, worse, ended]) {
        if (!story) continue;
        expect(story.headline.default).not.toMatch(/["']\{|\}["']/);
        for (const value of Object.values(story.headline.params ?? {})) {
          expect(String(value)).not.toMatch(/^'.*'$/);
        }
      }
    });

    if (ended) {
      it(`${kind}: the story of the end does not say the trouble goes on`, () => {
        const said = [
          ended.headline,
          ...ended.findings.map((group) => group.symptom),
          ...ended.findings.flatMap((g) => g.items).flatMap((i) => (i.context ? [i.context] : [])),
        ].map((text) => resolveStoredText(text));
        // The title of an automation's own problem is the author's text.
        const own = kind === "automation problem" ? said.slice(1) : said;
        expect(own.filter((text) => STILL_GOING.test(text))).toEqual([]);
        expect(ended.findings.flatMap((g) => g.items).some((i) => i.state === "failing")).toBe(false);
      });
    }
  }
});
