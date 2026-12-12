import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  importBackendModule,
  resolveBackendModulePath,
} from "./backend-module";

let root: string;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "backend-module-"));
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function writePackage({
  name,
  pkg,
}: {
  name: string;
  pkg: Record<string, unknown>;
}): string {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg));
  return dir;
}

describe("resolveBackendModulePath", () => {
  it("points a single-package plugin at its ./backend export", () => {
    const dir = writePackage({
      name: "single",
      pkg: {
        name: "@acme/widget",
        exports: { "./backend": { import: "./src/backend/index.ts" } },
        checkstack: { type: "plugin" },
      },
    });
    expect(resolveBackendModulePath({ packagePath: dir, type: "plugin" })).toBe(
      path.join(dir, "src/backend/index.ts"),
    );
  });

  it("leaves a backend package to its own main entry", () => {
    const dir = writePackage({
      name: "three",
      pkg: { name: "@acme/widget-backend", main: "src/index.ts" },
    });
    expect(resolveBackendModulePath({ packagePath: dir, type: "backend" })).toBe(dir);
  });
});

describe("importBackendModule", () => {
  it("imports ./backend of a single-package plugin by package name", async () => {
    const imported: string[] = [];
    await importBackendModule({
      name: "@acme/widget",
      path: "/nowhere",
      type: "plugin",
      importer: async (specifier) => {
        imported.push(specifier);
        return { default: {} };
      },
    });
    expect(imported).toEqual(["@acme/widget/backend"]);
  });

  it("imports the package itself for the three-package form", async () => {
    const imported: string[] = [];
    await importBackendModule({
      name: "@acme/widget-backend",
      path: "/nowhere",
      type: "backend",
      importer: async (specifier) => {
        imported.push(specifier);
        return { default: {} };
      },
    });
    expect(imported).toEqual(["@acme/widget-backend"]);
  });

  it("falls back to the on-disk backend file when the name does not resolve", async () => {
    const dir = writePackage({
      name: "fallback",
      pkg: {
        name: "@acme/fallback",
        exports: { "./backend": "./src/backend/index.ts" },
        checkstack: { type: "plugin" },
      },
    });
    const imported: string[] = [];
    const result = await importBackendModule({
      name: "@acme/fallback",
      path: dir,
      type: "plugin",
      importer: async (specifier) => {
        imported.push(specifier);
        if (specifier.startsWith("@acme/")) throw new Error("not installed");
        return { default: "the plugin" };
      },
    });
    expect(imported).toEqual([
      "@acme/fallback/backend",
      path.join(dir, "src/backend/index.ts"),
    ]);
    expect(String(result.default)).toBe("the plugin");
  });

  it("imports a runtime-installed package by its real path, never by name", async () => {
    const dir = writePackage({
      name: "store-a/node_modules/@acme/runtime",
      pkg: {
        name: "@acme/runtime",
        exports: { "./backend": "./dist/backend.js" },
        checkstack: { type: "plugin" },
      },
    });
    const linkParent = path.join(root, "runtime/node_modules/@acme");
    fs.mkdirSync(linkParent, { recursive: true });
    const link = path.join(linkParent, "runtime");
    fs.symlinkSync(dir, link, "dir");

    const imported: string[] = [];
    await importBackendModule({
      name: "@acme/runtime",
      path: link,
      type: "plugin",
      runtimeInstalled: true,
      importer: async (specifier) => {
        imported.push(specifier);
        return { default: "the plugin" };
      },
    });
    expect(imported).toEqual([
      path.join(fs.realpathSync(dir), "dist/backend.js"),
    ]);
  });
});
