import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";
import { findCountPlurals, isCountExpression } from "./count-plurals.logic.ts";

/**
 * Guard: no count interpolation is followed by an unconditional plural noun.
 *
 * The UI used to print "1 runs", "Delete 1 systems", "1 spans", "1 records".
 * Every count noun now goes through `countLabel({ count, singular, plural? })`
 * from `@checkstack/common`, which picks the singular form for exactly one. A
 * count that is provably always >= 2 still uses the helper, so there is no
 * allowlist and no baseline: every hit is a bug.
 */

describe("isCountExpression", () => {
  it("detects count words, including camelCase and `.size`", () => {
    expect(isCountExpression({ expression: "data.total" })).toBe(true);
    expect(isCountExpression({ expression: "summary.counts[i] ?? 0" })).toBe(true);
    expect(isCountExpression({ expression: "names.all.length" })).toBe(true);
    expect(isCountExpression({ expression: "blob.sizeBytes" })).toBe(true);
    expect(isCountExpression({ expression: "data.summary.spanCount" })).toBe(true);
    expect(isCountExpression({ expression: "ids.length" })).toBe(true);
  });

  it("detects number formatters", () => {
    expect(isCountExpression({ expression: "formatNumber(droppedDatapoints)" })).toBe(
      true,
    );
    expect(isCountExpression({ expression: "formatCount(runsPerDay(x))" })).toBe(true);
  });

  it("does not treat a word that merely contains 'count' as a count", () => {
    expect(isCountExpression({ expression: "chatAccount" })).toBe(false);
    expect(isCountExpression({ expression: "accountName" })).toBe(false);
  });
});

describe("findCountPlurals", () => {
  it("flags a JSX count interpolation before a plural noun", () => {
    expect(findCountPlurals({ source: "<span>{data.total} runs</span>" })).toEqual([
      { expression: "data.total", noun: "runs" },
    ]);
  });

  it("flags a template-literal count interpolation before a plural noun", () => {
    expect(findCountPlurals({ source: "`Delete ${ids.length} systems`" })).toEqual([
      { expression: "ids.length", noun: "systems" },
    ]);
  });

  it("accepts a countLabel call and a singular noun", () => {
    expect(
      findCountPlurals({
        source: "{countLabel({ count: data.total, singular: \"run\" })}",
      }),
    ).toEqual([]);
    expect(findCountPlurals({ source: "{data.total} run" })).toEqual([]);
  });

  it("ignores words that end in s but are not plural nouns", () => {
    expect(findCountPlurals({ source: "{items.length} is fine" })).toEqual([]);
    expect(findCountPlurals({ source: "{formatNumber(latencyMs)} ms" })).toEqual([]);
    expect(findCountPlurals({ source: "{obj} satisfies Foo" })).toEqual([]);
    expect(findCountPlurals({ source: "{raw.byteLength} exceeds the cap" })).toEqual([]);
  });

  it("ignores a JSDoc link and a camelCase prop", () => {
    expect(findCountPlurals({ source: "{@link sliceCount} slices" })).toEqual([]);
    expect(
      findCountPlurals({ source: "<X systemIds={systemIds} onStatuses={onStatuses} />" }),
    ).toEqual([]);
  });
});

/** A frontend, common or shared-UI source file. */
function isScannedFile({ file }: { file: string }): boolean {
  const pkg = file.split("/")[1] ?? "";
  return (
    pkg === "common" ||
    pkg === "ui" ||
    pkg.endsWith("-frontend") ||
    pkg.endsWith("-common")
  );
}

describe("count plurals in frontend and common sources", () => {
  it("no count interpolation is followed by a plural noun", () => {
    const root = path.resolve(import.meta.dir, "..");
    const offenders: string[] = [];
    for (const pattern of [
      "{core,plugins}/*/src/**/*.ts",
      "{core,plugins}/*/src/**/*.tsx",
    ]) {
      for (const file of new Glob(pattern).scanSync({ cwd: root })) {
        if (/\.(test|stories)\.tsx?$/.test(file) || file.includes("/generated/")) {
          continue;
        }
        if (!isScannedFile({ file })) continue;
        const source = readFileSync(path.join(root, file), "utf8");
        for (const hit of findCountPlurals({ source })) {
          offenders.push(`${file}: {${hit.expression}} ${hit.noun}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
