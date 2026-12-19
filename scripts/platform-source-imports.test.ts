/**
 * Guard (proposed guard 2 of the 1.0 extensibility audit): the dependency
 * direction holds in the SOURCE, not only in `package.json`.
 *
 * `check:dependency-direction` reads manifests. A platform or foundation file
 * that `import`s a domain package it never declared (a hoisted `node_modules`
 * hit, a relative `../../catalog-common/src/x` path into a sibling package, a
 * dynamic `import()`, an `import.meta.glob`) is invisible to it. This scans the
 * non-test sources of every platform package, the host shell (`core/frontend`,
 * `core/backend`) and the foundation packages and fails on:
 *  - a specifier naming a DOMAIN package (`@checkstack/<domain>-<flavour>` or a
 *    package under `plugins/`), whatever the import form, and
 *  - a relative specifier that climbs out of its own package (`../../x-common`).
 * The sets are derived (`DOMAIN_PLUGINS`, the `plugins/` folder), and a stale
 * allow-list entry fails.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import {
  DOMAIN_PLUGINS,
  FOUNDATION_PACKAGES,
  PLATFORM_PLUGINS,
} from "../core/scripts/src/doctor/dependency-direction.logic";

const ROOT = path.join(import.meta.dir, "..");
const FLAVOURS = ["common", "backend", "frontend", "backend-api"] as const;

function packageNames(): { domain: Set<string>; dirs: string[] } {
  const domain = new Set<string>();
  for (const stem of DOMAIN_PLUGINS) {
    for (const flavour of FLAVOURS) domain.add(`@checkstack/${stem}-${flavour}`);
  }
  for (const manifest of new Glob("plugins/*/package.json").scanSync({ cwd: ROOT })) {
    const json = JSON.parse(readFileSync(path.join(ROOT, manifest), "utf8")) as {
      name?: string;
    };
    if (json.name) domain.add(json.name);
  }
  const dirs = ["core/frontend", "core/backend"];
  for (const stem of PLATFORM_PLUGINS) {
    for (const flavour of FLAVOURS) dirs.push(`core/${stem}-${flavour}`);
  }
  for (const name of FOUNDATION_PACKAGES) dirs.push(`core/${name.replace("@checkstack/", "")}`);
  return {
    domain,
    dirs: dirs.filter((dir) => existsSync(path.join(ROOT, dir, "package.json"))),
  };
}

/** Every module specifier a file names: static, dynamic, `require` and `import.meta.glob`. */
export function specifiersOf({ code, file }: { code: string; file: string }): string[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const text = (node: ts.Node | undefined) =>
    node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ? node.text
      : undefined;
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier
    ) {
      const value = text(node.moduleSpecifier);
      if (value) found.push(value);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const isImport = callee.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(callee) && callee.text === "require";
      const isGlob =
        ts.isPropertyAccessExpression(callee) && callee.name.text === "glob";
      if (isImport || isRequire || isGlob) {
        const value = text(node.arguments[0]);
        if (value) found.push(value);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** A specifier that may leave its package or name a plugin, and why that is not a layering violation. */
const ALLOWED: ReadonlyArray<{ file: string; specifier: string; reason: string }> = [
  {
    file: "core/frontend/src/plugin-loader.ts",
    specifier: "../../*-frontend/src/index.tsx",
    reason:
      "Composition root: the shell discovers the bundled first-party frontends with `import.meta.glob`; it names no plugin, it loads whatever the monorepo contains.",
  },
  {
    file: "core/frontend/src/plugin-loader.ts",
    specifier: "../../../plugins/*-frontend/src/index.tsx",
    reason: "Composition root glob over the bundled `plugins/` frontends (three-package form).",
  },
  {
    file: "core/frontend/src/plugin-loader.ts",
    specifier: "../../../plugins/*/src/frontend/index.tsx",
    reason: "Composition root glob over the bundled `plugins/` frontends (single-package form).",
  },
  {
    file: "core/frontend/src/build/chunk-singleton-guard.ts",
    specifier: "../../../common/src/content-hashed-file",
    reason:
      "Build-time (vite) helper: it must run before workspace packages resolve, so it imports one pure FOUNDATION source file (`@checkstack/common`) by path. Foundation, not domain.",
  },
  {
    file: "core/frontend/src/build/boot-hints.ts",
    specifier: "../../../auth-frontend/src/lib/session-prefetch",
    reason:
      "Build-time (vite) helper importing one pure source file of a PLATFORM package (auth-frontend, same layer or below the shell) by path; not a domain package.",
  },
];

function violations(): string[] {
  const { domain, dirs } = packageNames();
  const out: string[] = [];
  for (const dir of dirs) {
    for (const file of new Glob(`${dir}/src/**/*.{ts,tsx}`).scanSync({ cwd: ROOT })) {
      if (/\.(test|it\.test|stories)\.tsx?$/.test(file)) continue;
      if (/(generated|fixture|test-support|test-utils)/.test(file)) continue;
      const code = readFileSync(path.join(ROOT, file), "utf8");
      for (const specifier of specifiersOf({ code, file })) {
        const named = [...domain].find(
          (name) => specifier === name || specifier.startsWith(`${name}/`),
        );
        if (named) {
          out.push(`${file}: imports the domain package ${specifier}`);
          continue;
        }
        if (specifier.startsWith(".")) {
          const resolved = path.relative(
            path.join(ROOT, dir),
            path.resolve(path.dirname(path.join(ROOT, file)), specifier),
          );
          if (resolved.startsWith("..")) {
            out.push(`${file}: relative import ${specifier} leaves its package`);
          }
        }
      }
    }
  }
  return out.filter(
    (entry) =>
      !ALLOWED.some(
        (allowed) =>
          entry.startsWith(`${allowed.file}:`) && entry.includes(allowed.specifier),
      ),
  );
}

describe("guard: platform sources import no domain package", () => {
  it("extracts every import form", () => {
    const code = `
      import a from "@checkstack/catalog-common";
      export { b } from "./b";
      const c = await import("@checkstack/slo-frontend");
      const d = require("@checkstack/incident-common");
      const e = import.meta.glob("../../x-common/src/*.ts");
    `;
    expect(specifiersOf({ code, file: "x.ts" })).toEqual([
      "@checkstack/catalog-common",
      "./b",
      "@checkstack/slo-frontend",
      "@checkstack/incident-common",
      "../../x-common/src/*.ts",
    ]);
  });

  it("no platform, shell or foundation source imports a domain package or climbs out of its package", () => {
    expect(violations()).toEqual([]);
  });

  it("keeps no stale allow-list entry and gives each a reason", () => {
    const { dirs } = packageNames();
    for (const allowed of ALLOWED) {
      expect(dirs.some((dir) => allowed.file.startsWith(`${dir}/`))).toBe(true);
      const code = readFileSync(path.join(ROOT, allowed.file), "utf8");
      expect(specifiersOf({ code, file: allowed.file })).toContain(allowed.specifier);
      expect(allowed.reason.length).toBeGreaterThan(30);
    }
  });
});
