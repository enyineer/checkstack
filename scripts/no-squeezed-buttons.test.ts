import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");

/**
 * A `Button` with a box, squeezed to 20 or 24px by hand, looks fine with a
 * mouse and turns into a 44px tall box on a phone. A small control in a line of
 * text is a `Chip`: its target grows for a finger, its box does not.
 */
const SQUEEZED = /(?<![\w:-])h-(?:4|5|6)(?![\w.])/;

export function findSqueezedButtons({ source }: { source: string }): number[] {
  const lines: number[] = [];
  for (const match of source.matchAll(/<Button\b/g)) {
    // The opening tag ends at the first ">" outside braces that is not an arrow.
    let depth = 0;
    let end = match.index;
    for (; end < source.length; end += 1) {
      const char = source[end];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === ">" && depth === 0) break;
    }
    const tag = source.slice(match.index, end);
    const className = /className=(?:"[^"]*"|\{(?:[^{}]|\{[^{}]*\})*\})/.exec(tag)?.[0] ?? "";
    const boxless = /variant="(?:ghost|link)"/.test(tag);
    if (SQUEEZED.test(className) && !boxless) {
      lines.push(source.slice(0, match.index).split("\n").length);
    }
  }
  return lines;
}

describe("small buttons with a box", () => {
  test("finds a squeezed button, not a boxless or normal one", () => {
    expect(
      findSqueezedButtons({
        source: '<Button variant="secondary" onClick={() => go()} className="h-5 px-1">x</Button>',
      }),
    ).toEqual([1]);
    expect(findSqueezedButtons({ source: '<Button variant="ghost" className="h-6">x</Button>' })).toEqual([]);
    expect(
      findSqueezedButtons({ source: '<Button><Icon className="h-4 w-4" /></Button>' }),
    ).toEqual([]);
  });

  test("the app uses Chip instead", () => {
    const findings: string[] = [];
    for (const pattern of ["core/*/src/**/*.tsx", "plugins/*/src/**/*.tsx"]) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (file.includes(".test.")) continue;
        const source = readFileSync(path.join(ROOT, file), "utf8");
        for (const line of findSqueezedButtons({ source })) findings.push(`${file}:${line}`);
      }
    }
    expect(findings).toEqual([]);
  });
});
