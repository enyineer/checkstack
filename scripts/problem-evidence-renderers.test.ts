import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";

/**
 * Every problem kind gets a readable evidence panel on the problem page, and
 * that panel is tested. For the whole repository this guard asserts:
 *
 * - every `defineProblemKind` in a `*-common` package has an evidence
 *   renderer (`defineProblemEvidenceRenderer({ scope, kind: <kind>, ... })`) in a frontend
 *   (a kind without one falls back to a raw key/value table);
 * - the renderer is registered: its export name appears in the file of its
 *   frontend that calls `createFrontendPlugin` (an unregistered renderer is
 *   dead code);
 * - the renderer has a test next to it (`<file>.test.tsx`) that renders it by
 *   name (see `renderProblemEvidence` in `@checkstack/test-utils-frontend`).
 */

const ROOT = join(import.meta.dir, "..");

function sourceFiles({ dir, ext }: { dir: string; ext: RegExp }): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "generated" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles({ dir: path, ext }));
    else if (ext.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

function packages({ suffix }: { suffix: string }): string[] {
  return ["core", "plugins"].flatMap((top) =>
    readdirSync(join(ROOT, top))
      .filter((name) => name.endsWith(suffix))
      .map((name) => join(ROOT, top, name)),
  );
}

/** `export const <name> = defineProblemKind(` in every `*-common`. */
function problemKinds(): Array<{ name: string; file: string }> {
  return packages({ suffix: "-common" }).flatMap((pkg) =>
    sourceFiles({ dir: join(pkg, "src"), ext: /\.ts$/ })
      .filter((file) => !file.endsWith("test-fixtures.ts"))
      .flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/^export const (\w+) = defineProblemKind\(/gm)].map(
        (match) => ({ name: match[1]!, file: relative(ROOT, file) }),
      ),
    ),
  );
}

interface Renderer {
  kind: string;
  exportName: string;
  file: string;
  pkg: string;
}

/** `export const <exportName> = defineProblemEvidenceRenderer({ scope, kind: <kind>, ...` in every frontend. */
function renderers(): Renderer[] {
  return packages({ suffix: "-frontend" }).flatMap((pkg) =>
    sourceFiles({ dir: join(pkg, "src"), ext: /\.tsx?$/ }).flatMap((file) =>
      [
        ...readFileSync(file, "utf8").matchAll(
          /^export const (\w+) = defineProblemEvidenceRenderer\(\s*\{\s*scope,\s*kind:\s*(\w+)/gm,
        ),
      ].map((match) => ({ exportName: match[1]!, kind: match[2]!, file, pkg })),
    ),
  );
}

describe("problem evidence renderers", () => {
  const kinds = problemKinds();
  const all = renderers();

  test("the scan finds the kinds and renderers (guards the guard)", () => {
    expect(kinds.length).toBeGreaterThanOrEqual(14);
    expect(all.length).toBeGreaterThanOrEqual(14);
  });

  test("every problem kind has an evidence renderer", () => {
    const rendered = new Set(all.map((r) => r.kind));
    const missing = kinds.filter((k) => !rendered.has(k.name)).map((k) => `${k.name} (${k.file})`);
    expect(missing).toEqual([]);
  });

  test("every renderer is registered in its frontend plugin", () => {
    const unregistered = all
      .filter((r) => {
        const pluginFiles = sourceFiles({ dir: join(r.pkg, "src"), ext: /\.tsx?$/ })
          .map((file) => readFileSync(file, "utf8"))
          .filter((source) => source.includes("createFrontendPlugin("));
        const used = new RegExp(`\\b${r.exportName}\\b`);
        return !pluginFiles.some((source) => used.test(source));
      })
      .map((r) => `${r.exportName} (${relative(ROOT, r.file)})`);
    expect(unregistered).toEqual([]);
  });

  test("every renderer has a test that renders it", () => {
    const untested = all
      .filter((r) => {
        const testFile = join(dirname(r.file), basename(r.file).replace(/\.tsx?$/, ".test.tsx"));
        if (!existsSync(testFile)) return true;
        const source = readFileSync(testFile, "utf8");
        return !new RegExp(`renderer: ${r.exportName}\\b`).test(source);
      })
      .map((r) => `${r.exportName} (${relative(ROOT, r.file)})`);
    expect(untested).toEqual([]);
  });
});
