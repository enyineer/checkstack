import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { generateExportSnapshots } from "./generate";
import { exportSnapshotSchema } from "./schema";

const roots: string[] = [];

function makePackage({ files }: { files: Record<string, string> }): string {
  const dir = mkdtempSync(path.join(tmpdir(), "export-snapshot-"));
  roots.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
  return dir;
}

function snapshotOf({ dir }: { dir: string }) {
  const { files, warnings } = generateExportSnapshots({ packageDirs: [dir] });
  const file = files[0];
  if (!file) throw new Error("no snapshot generated");
  return {
    snapshot: exportSnapshotSchema.parse(JSON.parse(file.content)),
    warnings,
    file,
  };
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("generateExportSnapshots", () => {
  test("records kinds, resolves re-exports and tells types from values", () => {
    const dir = makePackage({
      files: {
        "package.json": JSON.stringify({
          name: "@fixture/pkg",
          exports: {
            ".": "./src/index.ts",
            "./sub": { import: "./src/sub.ts" },
          },
        }),
        "src/index.ts": `
          export * from "./values";
          export type { OnlyType } from "./types";
          export { renamed as publicName } from "./values";
          export * as helpers from "./values";
          export default function main() {}
        `,
        "src/values.ts": `
          export function fn() {}
          export class Klass {}
          export const konst = 1;
          export let mutable = 1;
          export enum Colour { Red }
          export interface Shape { a: string }
          export type Alias = string;
          export const Both = { a: 1 };
          export type Both = typeof Both;
          export const renamed = 2;
          export namespace Space { export const inner = 1; }
        `,
        "src/types.ts": `export interface OnlyType { x: number }`,
        "src/sub.ts": `export const subValue = 1;`,
      },
    });
    const { snapshot } = snapshotOf({ dir });

    expect(snapshot.package).toBe("@fixture/pkg");
    expect(snapshot.hasExportsMap).toBe(true);
    expect(Object.keys(snapshot.entryPoints)).toEqual([".", "./sub"]);
    expect(snapshot.entryPoints["./sub"]).toEqual({ subValue: "const" });
    expect(snapshot.entryPoints["."]).toMatchObject({
      fn: "function",
      Klass: "class",
      konst: "const",
      mutable: "variable",
      Colour: "enum",
      Shape: "interface",
      Alias: "type",
      Both: "const+type",
      OnlyType: "interface",
      publicName: "const",
      helpers: "namespace",
      Space: "namespace",
      default: "function",
    });
  });

  test("falls back to main without an exports map and skips private packages", () => {
    const dir = makePackage({
      files: {
        "package.json": JSON.stringify({
          name: "@fixture/main",
          main: "src/index.ts",
        }),
        "src/index.ts": `export const a = 1;`,
      },
    });
    const { snapshot } = snapshotOf({ dir });
    expect(snapshot.hasExportsMap).toBe(false);
    expect(snapshot.entryPoints["."]).toEqual({ a: "const" });

    const privateDir = makePackage({
      files: {
        "package.json": JSON.stringify({
          name: "p",
          private: true,
          main: "src/index.ts",
        }),
        "src/index.ts": `export const a = 1;`,
      },
    });
    expect(
      generateExportSnapshots({ packageDirs: [privateDir] }).files,
    ).toEqual([]);
  });

  test("records wildcard patterns and warns about missing targets", () => {
    const dir = makePackage({
      files: {
        "package.json": JSON.stringify({
          name: "@fixture/wild",
          exports: {
            ".": "./src/index.ts",
            "./src/*": "./src/*",
            "./package.json": "./package.json",
            "./built": "./dist/built.js",
          },
        }),
        "src/index.ts": `export const a = 1;`,
      },
    });
    const { snapshot, warnings } = snapshotOf({ dir });
    expect(snapshot.patterns).toEqual(["./src/*"]);
    expect(Object.keys(snapshot.entryPoints)).toEqual(["."]);
    expect(warnings).toEqual([
      expect.stringContaining(
        'entry "./built" -> ./dist/built.js does not exist',
      ),
    ]);
  });

  test("output is deterministic and sorted by code unit", () => {
    const files = {
      "package.json": JSON.stringify({
        name: "@fixture/det",
        main: "src/index.ts",
      }),
      "src/index.ts": `export const b = 1; export const a = 2; export const B = 3;`,
    };
    const first = snapshotOf({ dir: makePackage({ files }) }).file.content;
    const second = snapshotOf({ dir: makePackage({ files }) }).file.content;
    expect(first).toBe(second);
    expect(Object.keys(JSON.parse(first).entryPoints["."])).toEqual([
      "B",
      "a",
      "b",
    ]);
  });
});
