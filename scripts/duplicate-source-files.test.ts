import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard (L2 of the final architecture critique): no copy-pasted modules.
 *
 * `environment-check.ts` lived three times, byte for byte, in the log, metric
 * and trace stream backends (and `respond.ts` twice); a fix to one copy never
 * reached the others. A module two packages need lives ONCE in the package
 * both may depend on (a `*-common`, a `*-utils` helper or the owning plugin's
 * export) and both import it.
 *
 * This fails when two source files in different packages have the same
 * content, ignoring whitespace and comments. Tiny files (re-export barrels,
 * a plugin metadata line) are below the threshold and stay allowed.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const MIN_CODE_LINES = 10;

export function normalizeSource(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/^\s*\/\/.*$/, "").trim())
    .filter((line) => line !== "")
    .join("\n");
}

function packageOf(file: string): string {
  return file.split("/").slice(0, 2).join("/");
}

export function findDuplicateModules({
  files,
}: {
  files: ReadonlyArray<{ file: string; source: string }>;
}): string[][] {
  const byContent = new Map<string, string[]>();
  for (const { file, source } of files) {
    const normalized = normalizeSource(source);
    if (normalized.split("\n").length < MIN_CODE_LINES) continue;
    const list = byContent.get(normalized) ?? [];
    list.push(file);
    byContent.set(normalized, list);
  }
  return [...byContent.values()]
    .filter((group) => new Set(group.map((file) => packageOf(file))).size > 1)
    .map((group) => group.toSorted());
}

describe("findDuplicateModules", () => {
  const body = Array.from({ length: 12 }, (_, index) => `export const v${index} = ${index};`).join("\n");

  it("flags the same module in two packages, ignoring comments and whitespace", () => {
    expect(
      findDuplicateModules({
        files: [
          { file: "core/a-backend/src/x.ts", source: `/** a */\n${body}` },
          { file: "core/b-backend/src/y.ts", source: `// b\n  ${body}` },
        ],
      }),
    ).toEqual([["core/a-backend/src/x.ts", "core/b-backend/src/y.ts"]]);
  });

  it("ignores tiny files and copies inside one package", () => {
    expect(
      findDuplicateModules({
        files: [
          { file: "core/a/src/index.ts", source: 'export * from "./x";' },
          { file: "core/b/src/index.ts", source: 'export * from "./x";' },
          { file: "core/a/src/one.ts", source: body },
          { file: "core/a/src/two.ts", source: body },
        ],
      }),
    ).toEqual([]);
  });
});

describe("no copy-pasted modules across packages", () => {
  it("every non-trivial source module exists once", () => {
    const files: Array<{ file: string; source: string }> = [];
    for (const pattern of ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"]) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (/\.(test|stories)\.tsx?$/.test(file) || file.includes("/generated/")) continue;
        files.push({ file, source: readFileSync(path.join(ROOT, file), "utf8") });
      }
    }
    expect(findDuplicateModules({ files })).toEqual([]);
  });
});
