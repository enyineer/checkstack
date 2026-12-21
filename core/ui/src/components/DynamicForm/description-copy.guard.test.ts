import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Guard: field descriptions are read by operators, so they never explain how a
 * value is STORED ("(stored in seconds)"): a duration field lets the person
 * pick a unit. `getCleanDescription` strips the phrase at render time as a
 * safety net, but the source text must not carry it.
 */
const root = join(import.meta.dir, "../../../../..");
const PHRASE = /\(stored in (?:milli|micro)?(?:seconds?|minutes?|hours?|days?)[,)]/i;

function walk({ dir, out }: { dir: string; out: string[] }): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk({ dir: path, out });
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|stories)\./.test(name)) out.push(path);
  }
  return out;
}

/** Quoted string literals (not comments) that contain the phrase. */
function offendingLiteral({ source }: { source: string }): boolean {
  return source
    .split("\n")
    .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
    .some((line) => PHRASE.test(line));
}

describe("field descriptions never explain storage units", () => {
  it("has no '(stored in <unit>)' in any description", () => {
    const offenders = ["core", "plugins"]
      .flatMap((top) => walk({ dir: join(root, top), out: [] }))
      .filter((file) => offendingLiteral({ source: readFileSync(file, "utf8") }))
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });
});
