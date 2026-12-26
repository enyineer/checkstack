import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { publicApiPackages } from "../core/scripts/src/api-report/generate";
import {
  checkExamples,
  documentedFiles,
  extractCommentExamples,
  importsFor,
} from "./jsdoc-examples.logic";

/**
 * Guard: the examples in the JSDoc of the plugin-facing packages compile.
 *
 * To fix a finding, correct the example. If the code around it is missing (a
 * value the plugin would have at hand), use a name of
 * `scripts/fixtures/jsdoc-example-context.tsx.txt`.
 */
const ROOT = path.join(import.meta.dir, "..");

/** `@checkstack/x` + `./host` -> `@checkstack/x/host`. */
const specifierOf = ({ name, subpath }: { name: string; subpath: string }): string =>
  subpath === "." ? name : `${name}${subpath.slice(1)}`;

describe("extractCommentExamples", () => {
  it("reads fenced code anywhere in the comment, with its line", () => {
    const comment = [
      "/**",
      " * Adds.",
      " *",
      " * ```ts",
      " * add({ a: 1 });",
      " * ```",
      " * ```bash",
      " * bun run add",
      " * ```",
      " */",
    ].join("\n");
    expect(extractCommentExamples({ comment })).toEqual([
      { line: 4, code: "add({ a: 1 });", extension: "ts" },
    ]);
  });

  it("reads an @example without a fence up to the next tag", () => {
    const comment = "/**\n * @example Caption\n * <Add />\n * @returns nothing\n */";
    expect(extractCommentExamples({ comment })).toEqual([
      { line: 2, code: "<Add />", extension: "tsx" },
    ]);
  });
});

describe("importsFor", () => {
  it("imports what a block uses and does not declare, from the first source that has it", () => {
    const line = importsFor({
      code: "const local = add(value.add); type T = Sum;",
      extension: "ts",
      sources: [new Map([["add", "first"]]), new Map([["add", "second"], ["local", "second"], ["Sum", "second"]])],
    });
    expect(line).toBe('import { add } from "first"; import { Sum } from "second";');
  });
});

describe("checkExamples", () => {
  const check = (comment: string) => {
    const root = mkdtempSync(path.join(tmpdir(), "jsdoc-examples-"));
    try {
      const dir = path.join(root, "pkg");
      mkdirSync(path.join(dir, "src"), { recursive: true });
      const entry = path.join(dir, "src/index.ts");
      writeFileSync(entry, `${comment}\nexport const add = (args: { a: number }): number => args.a;\n`);
      const contextFile = path.join(root, "context.tsx");
      writeFileSync(contextFile, "export declare const count: number;\n");
      return checkExamples({
        root,
        packages: [{ name: "pkg", dir, entries: new Map([["pkg", entry]]) }],
        files: [entry],
        contextFile,
        libraries: {},
      }).problems.map(({ file, line, message }) => `${file}:${line} ${message}`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it("accepts a correct example and the parts a fragment leaves out", () => {
    expect(
      check('/**\n * @example\n * import { mine } from "./mine";\n * return add({ a: count + mine });\n */'),
    ).toEqual([]);
  }, 60_000);

  it("reports a wrong argument and an unknown name at their line", () => {
    expect(check("/**\n * @example\n * add({ b: 1 });\n * renamed();\n */")).toEqual([
      expect.stringContaining("pkg/src/index.ts:3 Object literal may only specify known properties"),
      "pkg/src/index.ts:4 Cannot find name 'renamed'.",
    ]);
  }, 60_000);
});

describe("JSDoc examples of the plugin-facing packages", () => {
  it("compile", () => {
    const dirs = [...new Bun.Glob("{core,plugins}/*/package.json").scanSync({ cwd: ROOT })]
      .map((manifest) => path.join(ROOT, path.dirname(manifest)))
      .toSorted();
    const packages = dirs.flatMap((dir) =>
      publicApiPackages({ packageDirs: [dir] }).map((pkg) => ({
        name: pkg.name,
        dir,
        entries: new Map(
          pkg.entries.map((entry) => [
            specifierOf({ name: pkg.name, subpath: entry.subpath }),
            entry.file,
          ]),
        ),
      })),
    );
    const { problems, blocks } = checkExamples({
      root: ROOT,
      packages,
      files: packages.flatMap((pkg) => documentedFiles({ packageDir: pkg.dir })),
      contextFile: path.join(ROOT, "scripts/fixtures/jsdoc-example-context.tsx.txt"),
      libraries: {
        react: path.join(ROOT, "core/ui"),
        "react/jsx-runtime": path.join(ROOT, "core/ui"),
        zod: path.join(ROOT, "core/backend-api"),
        "drizzle-orm": path.join(ROOT, "core/backend-api"),
        "drizzle-orm/pg-core": path.join(ROOT, "core/backend-api"),
        "bun:test": ROOT,
        "lucide-react": path.join(ROOT, "core/ui"),
      },
    });
    expect(blocks).toBeGreaterThan(100);
    expect(problems.map(({ file, line, message }) => `${file}:${line} ${message}`)).toEqual([]);
  }, 180_000);
});
