import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Published `@checkstack/*` packages ship their `.ts` sources, so the project
 * that installs them typechecks those sources. Any `@types/*` package a
 * source file needs must therefore be a runtime dependency: a devDependency
 * is not installed from npm, and the import fails with TS7016.
 *
 * `@types/react` and `@types/react-dom` are exempt: React is a peer and the
 * consumer supplies its own React types (the scaffold's frontend declares them).
 */
const ROOT = path.join(import.meta.dir, "..");
const PEER_PROVIDED = new Set(["@types/react", "@types/react-dom", "@types/bun"]);
const NON_SOURCE = /\.(test|it\.test|spec|stories)\.tsx?$/;

function sourceFiles({ dir }: { dir: string }): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "node_modules" ? [] : sourceFiles({ dir: file });
    }
    return /\.tsx?$/.test(entry.name) && !NON_SOURCE.test(entry.name) ? [file] : [];
  });
}

/** `@types/foo__bar` types the module `@foo/bar`; `@types/foo` types `foo`. */
function typedModule({ typesPackage }: { typesPackage: string }): string {
  const name = typesPackage.slice("@types/".length);
  const scoped = name.split("__");
  return scoped.length === 2 ? `@${scoped[0]}/${scoped[1]}` : name;
}

function importsModule({ source, module }: { source: string; module: string }): boolean {
  const escaped = module.replaceAll(/[/.]/g, (c) => `\\${c}`);
  return new RegExp(`(from |import\\()["']${escaped}(/[^"']*)?["']`).test(source);
}

function findMissingRuntimeTypes(): string[] {
  const problems: string[] = [];
  for (const top of ["core", "plugins"]) {
    for (const name of fs.readdirSync(path.join(ROOT, top))) {
      const dir = path.join(ROOT, top, name);
      const manifest = path.join(dir, "package.json");
      if (!fs.existsSync(manifest)) continue;
      const pkg = JSON.parse(fs.readFileSync(manifest, "utf8")) as {
        name: string;
        private?: boolean;
        devDependencies?: Record<string, string>;
      };
      if (pkg.private) continue;
      const devTypes = Object.keys(pkg.devDependencies ?? {}).filter(
        (dep) => dep.startsWith("@types/") && !PEER_PROVIDED.has(dep),
      );
      if (devTypes.length === 0) continue;
      const source = sourceFiles({ dir: path.join(dir, "src") })
        .map((file) => fs.readFileSync(file, "utf8"))
        .join("\n");
      for (const typesPackage of devTypes) {
        if (importsModule({ source, module: typedModule({ typesPackage }) })) {
          problems.push(`${pkg.name}: move ${typesPackage} to dependencies`);
        }
      }
    }
  }
  return problems;
}

describe("published packages", () => {
  it("declare the @types their shipped sources import as dependencies", () => {
    expect(findMissingRuntimeTypes()).toEqual([]);
  });

  it("maps scoped @types names to their module", () => {
    expect(typedModule({ typesPackage: "@types/babel__core" })).toBe("@babel/core");
    expect(typedModule({ typesPackage: "@types/pg" })).toBe("pg");
  });

  it("matches static, subpath and dynamic imports only", () => {
    expect(importsModule({ source: 'import x from "pg";', module: "pg" })).toBe(true);
    expect(importsModule({ source: 'import x from "pg/lib";', module: "pg" })).toBe(true);
    expect(importsModule({ source: 'await import("pg")', module: "pg" })).toBe(true);
    expect(importsModule({ source: 'import x from "pg-boss";', module: "pg" })).toBe(false);
  });
});
