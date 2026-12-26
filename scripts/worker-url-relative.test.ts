/**
 * Guard: a browser Web Worker is created from a "./"- (or "../"-) relative URL
 * literal.
 *
 * Vite bundles a worker only for `new Worker(new URL("./x.ts", import.meta.url))`.
 * The `unicorn/relative-url-style` autofix rewrites "./x.ts" to "x.ts", which
 * still resolves in the browser during dev but leaves the production build
 * without the worker chunk (the ResultViewer's off-thread body parser broke
 * this way). Keep the prefix and disable the rule on that line.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..");
const WORKER_URL = /new\s+(?:Shared)?Worker\(\s*new\s+URL\(\s*(["'`])([^"'`]+)\1\s*,\s*import\.meta\.url/g;

/** Browser source files: every `*-frontend` package and `core/ui`. */
function browserSources(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path);
        continue;
      }
      if (/\.(ts|tsx)$/.test(name) && !name.includes(".test.")) found.push(path);
    }
  };
  for (const base of ["core", "plugins"]) {
    for (const pkg of readdirSync(join(ROOT, base))) {
      if (!(pkg.endsWith("-frontend") || (base === "core" && pkg === "ui"))) continue;
      const src = join(ROOT, base, pkg, "src");
      try {
        if (statSync(src).isDirectory()) walk(src);
      } catch {
        // package without src/
      }
    }
  }
  return found;
}

describe("web worker URLs", () => {
  const sources = browserSources();

  it("finds the ResultViewer body-parser worker", () => {
    const hits = sources.filter((path) => {
      WORKER_URL.lastIndex = 0;
      return WORKER_URL.test(readFileSync(path, "utf8"));
    });
    expect(hits.map((path) => relative(ROOT, path))).toContain(
      "core/ui/src/components/ResultViewer/useParsedBody.ts",
    );
  });

  it("every worker URL is a ./ or ../ relative literal", () => {
    const problems: string[] = [];
    for (const path of sources) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(WORKER_URL)) {
        const url = match[2] ?? "";
        if (!url.startsWith("./") && !url.startsWith("../")) {
          problems.push(`${relative(ROOT, path)}: new URL("${url}") must start with "./"`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
