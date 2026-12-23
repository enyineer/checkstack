import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard (M5 of the final architecture critique): ONE duration formatter.
 *
 * `formatDuration` in `core/common/src/duration.ts` is the only place that
 * turns a duration into text (styles `words` / `compact`, `smallest`,
 * `maxParts`, `fractional`). The same duration used to print in four styles
 * because every surface grew its own copy.
 *
 * - No other module may define a `formatDuration`.
 * - A domain wrapper named `format<Something>Duration` must delegate to the
 *   shared `formatDuration` (it may only add domain rules such as "no chip for
 *   zero"), never re-implement the unit arithmetic.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const CANONICAL = "core/common/src/duration.ts";

const DEFINITION =
  /(?:function\s+(format\w*Duration)\s*\(|(?:const|let)\s+(format\w*Duration)\s*=)/g;

interface Finding {
  file: string;
  name: string;
  problem: string;
}

/** The body of the definition starting at `index` (up to its closing brace). */
function bodyFrom({ source, index }: { source: string; index: number }): string {
  // Skip the parameter list (it may destructure `{ ms }`), then take the body.
  let paren = source.indexOf("(", index);
  if (paren === -1) return "";
  for (let depth = 0; paren < source.length; paren++) {
    if (source[paren] === "(") depth++;
    if (source[paren] === ")" && --depth === 0) break;
  }
  const open = source.indexOf("{", paren);
  if (open === -1) return "";
  let depth = 0;
  for (let cursor = open; cursor < source.length; cursor++) {
    const char = source[cursor];
    if (char === "{") depth++;
    if (char === "}") {
      depth--;
      if (depth === 0) return source.slice(open, cursor + 1);
    }
  }
  return source.slice(open);
}

export function findDurationFormatterCopies({
  file,
  source,
}: {
  file: string;
  source: string;
}): Finding[] {
  if (file === CANONICAL) return [];
  const findings: Finding[] = [];
  for (const match of source.matchAll(DEFINITION)) {
    const name = match[1] ?? match[2] ?? "";
    if (name === "formatDuration") {
      findings.push({ file, name, problem: "redefines the shared formatDuration" });
      continue;
    }
    const body = bodyFrom({ source, index: match.index ?? 0 });
    if (!/\bformatDuration\(/.test(body)) {
      findings.push({
        file,
        name,
        problem: "formats a duration without delegating to the shared formatDuration",
      });
    }
  }
  return findings;
}

describe("findDurationFormatterCopies", () => {
  it("flags a local formatDuration and a non-delegating wrapper", () => {
    expect(
      findDurationFormatterCopies({
        file: "x.ts",
        source: "export function formatDuration(ms: number) { return `${ms}ms`; }",
      }).map((finding) => finding.name),
    ).toEqual(["formatDuration"]);
    expect(
      findDurationFormatterCopies({
        file: "x.ts",
        source: "const formatRunDuration = (ms: number) => { return `${ms / 1000}s`; };",
      }).map((finding) => finding.name),
    ).toEqual(["formatRunDuration"]);
  });

  it("accepts a wrapper that delegates", () => {
    expect(
      findDurationFormatterCopies({
        file: "x.ts",
        source:
          "export function formatWallDuration({ ms }: { ms: number }) {\n  return formatDuration({ ms, style: \"compact\" });\n}",
      }),
    ).toEqual([]);
  });
});

/**
 * A unit glued to a number by hand: `${minutes}m`. Read only where people read
 * (frontends, `*-common`, the UI kit). The bounds of a duration field are
 * literals in that form ("7d") and errors for a log may name raw milliseconds.
 */
const GLUED_UNIT = /\$\{(?:[^}]*\}(?:ms|m|h|d)|[^}]*(?:[Ss]ec|1_?000)[^}]*\}s)(?=[`\s])/;
const DURATION_BOUND =
  /\b(?:min|max)\b\s*[=:]|_(?:MIN|MAX)\s*=|DurationLiteral|(?:Error|logger\.\w+)\(|^\s*super\(/;

export function gluedUnitsIn({ source }: { source: string }): number[] {
  return source.split("\n").flatMap((line, index) => {
    if (/^\s*(?:\/\/|\*|\/\*)/.test(line) || !GLUED_UNIT.test(line) || DURATION_BOUND.test(line)) {
      return [];
    }
    return [index + 1];
  });
}

describe("gluedUnitsIn", () => {
  it("flags a unit written by hand, not a plural or the bound of a field", () => {
    expect(gluedUnitsIn({ source: "return `${minutes}m`;" })).toEqual([1]);
    expect(gluedUnitsIn({ source: "return `${seconds}s ago`;" })).toEqual([1]);
    expect(gluedUnitsIn({ source: "return `${noun}s`;" })).toEqual([]);
    expect(gluedUnitsIn({ source: "  max: `${MAX_DAYS}d`," })).toEqual([]);
  });
});

/** Not a duration a person reads. */
const GLUED_EXCEPTIONS: Record<string, string> = {
  "core/frontend/src/boot/boot-shell.ts": "CSS animation times.",
};

describe("one duration formatter", () => {
  it("nobody writes a time unit after a number by hand", () => {
    const found = new Map<string, number[]>();
    for (const pattern of [
      "core/{*-frontend,*-common,common,frontend,ui}/src/**/*.{ts,tsx}",
      "plugins/{*-frontend,*-common}/src/**/*.{ts,tsx}",
    ]) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (/\.(test|stories)\.tsx?$/.test(file) || file.includes("/generated/")) continue;
        const lines = gluedUnitsIn({ source: readFileSync(path.join(ROOT, file), "utf8") });
        if (lines.length > 0) found.set(file, lines);
      }
    }
    expect([...found].filter(([file]) => !(file in GLUED_EXCEPTIONS))).toEqual([]);
    expect(Object.keys(GLUED_EXCEPTIONS).filter((file) => !found.has(file))).toEqual([]);
  });

  it("no package re-implements duration formatting", () => {
    const findings: Finding[] = [];
    for (const pattern of ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"]) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (/\.(test|stories)\.tsx?$/.test(file) || file.includes("/generated/")) continue;
        const source = readFileSync(path.join(ROOT, file), "utf8");
        findings.push(...findDurationFormatterCopies({ file, source }));
      }
    }
    expect(
      findings.map((finding) => `${finding.file}: ${finding.name} ${finding.problem}`),
    ).toEqual([]);
  });
});
