import { describe, expect, test } from "bun:test";
import { resolveEntryPoints } from "./entry-points";

const exists = (known: string[]) => (file: string) => known.includes(file);

describe("resolveEntryPoints", () => {
  test("prefers types, then import; skips package.json and non-code targets", () => {
    const result = resolveEntryPoints({
      packageJson: {
        name: "p",
        exports: {
          ".": { import: "./src/a.ts", types: "./src/a.d.ts" },
          "./package.json": "./package.json",
          "./style": "./style.css",
        },
      },
      packageDir: "/pkg",
      fileExists: exists(["/pkg/src/a.d.ts", "/pkg/src/a.ts"]),
    });
    expect(result.entries).toEqual([{ subpath: ".", file: "/pkg/src/a.d.ts" }]);
  });

  test("a bare condition map is the root entry; wildcard keys are patterns", () => {
    const bare = resolveEntryPoints({
      packageJson: { name: "p", exports: { import: "./src/i.ts" } },
      packageDir: "/pkg",
      fileExists: exists(["/pkg/src/i.ts"]),
    });
    expect(bare.entries[0]?.subpath).toBe(".");
    const wild = resolveEntryPoints({
      packageJson: { name: "p", exports: { "./src/*": "./src/*" } },
      packageDir: "/pkg",
      fileExists: () => true,
    });
    expect(wild.patterns).toEqual(["./src/*"]);
    expect(wild.entries).toEqual([]);
  });

  test("types pointing at a missing dist falls back to main", () => {
    const result = resolveEntryPoints({
      packageJson: {
        name: "p",
        types: "./dist/index.d.ts",
        main: "src/index.ts",
      },
      packageDir: "/pkg",
      fileExists: exists(["/pkg/src/index.ts"]),
    });
    expect(result.hasExportsMap).toBe(false);
    expect(result.entries).toEqual([
      { subpath: ".", file: "/pkg/src/index.ts" },
    ]);
  });
});
