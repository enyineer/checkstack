/**
 * Repo guard: heavy libraries that no first route needs must stay behind a
 * dynamic `import()`. A STATIC import of one of them from `@checkstack/ui`
 * puts it (parse5 ~195 KB, ajv ~185 KB, fast-xml-parser ~54 KB) back on the
 * boot path of every plugin entry. Only the dedicated lazy loaders may name
 * them, and only inside `import(...)`.
 */
import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { mayContainHtml } from "./components/Markdown";

const LAZY_PACKAGES = ["ajv", "ajv-formats", "rehype-raw", "parse5", "hast-util-raw"];
// `fast-xml-parser` is also used by the editor's XML validator, which only ever
// loads inside the lazy Monaco chunk (TypefoxEditor).
const LAZY_ALLOWED_FILES = new Set(["components/CodeEditor/validateXmlTemplate.ts"]);

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [full]
      : [];
  });
}

describe("lazy heavy dependencies", () => {
  const root = import.meta.dir;

  it("keeps ajv, rehype-raw and fast-xml-parser behind dynamic import()", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(root)) {
      const rel = path.relative(root, file);
      if (LAZY_ALLOWED_FILES.has(rel)) continue;
      const text = fs.readFileSync(file, "utf8");
      for (const pkg of [...LAZY_PACKAGES, "fast-xml-parser"]) {
        // `import type` is erased at build time and is fine.
        const staticValueImport = new RegExp(
          `^\\s*(?:import|export)\\s+(?!type\\b)[^;]*?from\\s+["']${pkg}["']`,
          "m",
        );
        if (staticValueImport.test(text)) offenders.push(`${rel} -> ${pkg}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("mayContainHtml", () => {
  it("is true only for sources with tags, comments or declarations", () => {
    expect(mayContainHtml("<details><summary>x</summary></details>")).toBe(true);
    expect(mayContainHtml("a <b>bold</b> c")).toBe(true);
    expect(mayContainHtml("1 < 2 and 3 > 2")).toBe(false);
    expect(mayContainHtml("**plain** markdown [link](http://x)")).toBe(false);
  });
});
