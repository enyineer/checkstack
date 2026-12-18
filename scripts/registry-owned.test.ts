import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard for the owned-registry baseline (extensibility audit, proposed guard 8):
 * every package that OWNS an extension point must keep its contributions in a
 * `createOwnedRegistry` / `createOwnedList` (duplicate ids throw naming both
 * plugins, and the plugin manager removes a plugin's contributions on uninstall
 * through the process roster). A package that owns an extension point without
 * one must be listed in EXEMPT with the reason.
 */
const ROOT = path.join(import.meta.dir, "..");

/**
 * Packages whose extension points hold no per-plugin contribution state. Empty
 * on purpose: a `*-backend-api` package is checked against the package that
 * holds its store (below), so the contract packages need no exemption.
 */
const EXEMPT: Record<string, string> = {};

/**
 * A `*-backend-api` package DEFINES extension points; the registry that stores
 * the contributions lives in its implementation package, which is where the
 * owned store is required. By default that is the sibling `*-backend`; list the
 * packages here when the store lives elsewhere.
 */
const STORE_PACKAGES: Record<string, string[]> = {
  // The strategy and collector registries live in the execution package.
  "core/healthcheck-backend-api": ["core/healthcheck-execution"],
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".tsbuild" ||
      entry.name === "generated"
    )
      continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.(test|it\.test)\.tsx?$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

function packages(): Array<{
  dir: string;
  files: Array<{ path: string; text: string }>;
}> {
  const result: Array<{
    dir: string;
    files: Array<{ path: string; text: string }>;
  }> = [];
  for (const top of ["core", "plugins"]) {
    for (const name of fs.readdirSync(path.join(ROOT, top))) {
      const src = path.join(ROOT, top, name, "src");
      if (!fs.existsSync(src)) continue;
      result.push({
        dir: `${top}/${name}`,
        files: sourceFiles(src).map((file) => ({
          path: file,
          text: fs.readFileSync(file, "utf8"),
        })),
      });
    }
  }
  return result;
}

const OWNS_EXTENSION_POINT =
  /\bcreate(?:SingleOwner)?ExtensionPoint<[^>]+>\s*\(/;
const OWNED_STORE = /\bcreateOwned(?:Registry|List)\b/;

describe("owned registries", () => {
  const all = packages();

  it("every package that owns an extension point uses an owner-tracking registry", () => {
    const storeFiles = ({
      dir,
      files,
    }: {
      dir: string;
      files: (typeof all)[number]["files"];
    }) => {
      if (!dir.endsWith("-backend-api")) return files;
      const stores = STORE_PACKAGES[dir] ?? [
        dir.replace(/-backend-api$/, "-backend"),
      ];
      return stores.flatMap(
        (store) => all.find((other) => other.dir === store)?.files ?? [],
      );
    };
    const offenders = all
      .filter(
        ({ dir, files }) =>
          files.some((file) => OWNS_EXTENSION_POINT.test(file.text)) &&
          !storeFiles({ dir, files }).some((file) =>
            OWNED_STORE.test(file.text),
          ) &&
          !(dir in EXEMPT),
      )
      .map(({ dir }) => dir);
    expect(offenders).toEqual([]);
  });

  it("registry names are unique repo-wide", () => {
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const { files } of all) {
      for (const file of files) {
        for (const match of file.text.matchAll(
          /createOwned(?:Registry|List)(?:<[^(]*>)?\(\{[^}]*?\bname:\s*"([^"]+)"/gs,
        )) {
          const name = match[1] ?? "";
          const previous = seen.get(name);
          if (previous && previous !== file.path)
            duplicates.push(`${name}: ${previous} and ${file.path}`);
          seen.set(name, file.path);
        }
      }
    }
    expect(duplicates).toEqual([]);
  });

  it("no registry silently overwrites or keeps the first duplicate", () => {
    const hits: string[] = [];
    for (const { files } of all) {
      for (const file of files) {
        if (
          /already registered\.? (?:Overwriting|Ignoring|Keeping)/i.test(
            file.text,
          )
        )
          hits.push(file.path);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("queue and cache backend registries", () => {
  const read = (relative: string): string =>
    fs.readFileSync(path.join(ROOT, relative), "utf8");

  for (const kind of ["queue", "cache"] as const) {
    it(`${kind} backends live in an owner-tracking registry the manager is told about`, () => {
      const registry = read(
        `core/backend/src/services/${kind}-plugin-registry.ts`,
      );
      expect(registry).toMatch(
        new RegExp(
          `createOwnedRegistry<[^(]*\\(\\{\\s*name: "${kind}\\.backend"`,
        ),
      );
      // The manager hears about an uninstalled backend and drops what it built from it.
      expect(registry).toContain("onRemoved");
      expect(read(`core/backend/src/services/${kind}-manager.ts`)).toContain(
        "handleBackendRemoved",
      );
    });

    it(`the ${kind} settings page never recognises a backend by its id`, () => {
      const dir = path.join(ROOT, `core/${kind}-frontend/src`);
      const offenders = sourceFiles(dir)
        .filter((file) => /\.tsx?$/.test(file))
        .filter((file) => {
          const code = fs
            .readFileSync(file, "utf8")
            .replaceAll(/\/\*[\s\S]*?\*\//g, "")
            .replaceAll(/^\s*\/\/.*$/gm, "");
          return /["'](?:memory|redis|bullmq)["']/.test(code);
        })
        .map((file) => path.relative(ROOT, file));
      expect(offenders).toEqual([]);
    });

    it(`${kind} backends are never recognised by their id`, () => {
      const code = read(`core/backend/src/services/${kind}-manager.ts`)
        .replaceAll(/\/\*[\s\S]*?\*\//g, "")
        .replaceAll(/^\s*\/\/.*$/gm, "");
      expect(code).not.toMatch(/["'](?:memory|redis|bullmq)["']/);
    });
  }
});
