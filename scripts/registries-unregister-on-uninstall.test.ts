/**
 * Guard (proposed guard 8 of the 1.0 extensibility audit): every owned registry
 * is proven to forget a plugin's contributions when the plugin is uninstalled.
 *
 * `createOwnedRegistry` / `createOwnedList` give each registry
 * `unregisterByOwner`, and the plugin manager calls
 * `unregisterAllRegistriesByOwner` on uninstall. The mechanism is unit-tested
 * once in `core/backend-api`; what the mechanism cannot prove is that EACH
 * registry is wired to it and that nothing else holds a copy of the entry.
 * So every registry declared in the source (found by the AST, by its `name`)
 * must have a non-integration test IN ITS OWN PACKAGE that exercises
 * `unregisterByOwner` / `unregisterAllRegistriesByOwner` and names the registry
 * (its `name` string or its module). A new registry without one fails here.
 *
 * Note: a registry created inside the host that has no per-package test is
 * listed in {@link COVERED_ELSEWHERE} with the test that covers it.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = path.join(import.meta.dir, "..");

/** Registry name -> the test (any package) that proves it, when it is not in the registry's own package. */
const COVERED_ELSEWHERE: Record<string, string> = {};

interface RegistryDeclaration {
  name: string;
  file: string;
  packageDir: string;
}

export function registryDeclarations({
  code,
  file,
}: {
  code: string;
  file: string;
}): string[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      /^createOwned(Registry|List)$/.test(node.expression.text)
    ) {
      const arg = node.arguments[0];
      if (arg && ts.isObjectLiteralExpression(arg)) {
        for (const property of arg.properties) {
          if (
            ts.isPropertyAssignment(property) &&
            property.name.getText() === "name" &&
            ts.isStringLiteral(property.initializer)
          ) {
            names.push(property.initializer.text);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

const all = [...new Glob("{core,plugins}/*/src/**/*.ts").scanSync({ cwd: ROOT })].filter(
  (file) => !/node_modules|tsbuild|generated/.test(file),
);
const isTest = (file: string) => /\.test\.ts$/.test(file) && !/\.it\.test\.ts$/.test(file);
const packageOf = (file: string) => file.split("/").slice(0, 2).join("/");
const tests = all.filter((file) => isTest(file));
const testText = new Map(tests.map((file) => [file, readFileSync(path.join(ROOT, file), "utf8")]));

const declarations: RegistryDeclaration[] = all
  .filter((file) => !/\.test\./.test(file) && !file.startsWith("core/backend-api/src/owned-registry"))
  .flatMap((file) =>
    registryDeclarations({ code: readFileSync(path.join(ROOT, file), "utf8"), file }).map(
      (name) => ({ name, file, packageDir: packageOf(file) }),
    ),
  );

function isProven({ declaration }: { declaration: RegistryDeclaration }): boolean {
  const base = path.basename(declaration.file).replace(/\.ts$/, "");
  return tests.some((testFile) => {
    // A registry may be proven by a test of its package, or of the sibling
    // `*-backend-api` / `*-backend` package that holds the store.
    const sameStem =
      packageOf(testFile).replace(/-(backend-api|backend)$/, "") ===
      declaration.packageDir.replace(/-(backend-api|backend)$/, "");
    if (!sameStem && packageOf(testFile) !== declaration.packageDir) return false;
    const text = testText.get(testFile) ?? "";
    return (
      /unregisterByOwner|unregisterAllRegistriesByOwner/.test(text) &&
      (text.includes(`"${declaration.name}"`) ||
        text.includes(`/${base}"`) ||
        text.includes(`./${base}"`))
    );
  });
}

describe("guard: every owned registry is proven to unregister on uninstall", () => {
  it("finds the registries (AST, by name)", () => {
    expect(declarations.length).toBeGreaterThan(60);
    expect(
      registryDeclarations({
        code: `const r = createOwnedRegistry<X>({ name: "x.y", idMode: "global" });`,
        file: "a.ts",
      }),
    ).toEqual(["x.y"]);
  });

  it("each has a test in its package that unregisters by owner", () => {
    const unproven = declarations
      .filter((declaration) => !(declaration.name in COVERED_ELSEWHERE))
      .filter((declaration) => !isProven({ declaration }))
      .map((declaration) => `${declaration.name} (${declaration.file})`);
    expect(unproven).toEqual([]);
  });

  it("keeps no stale COVERED_ELSEWHERE entry", () => {
    const names = new Set(declarations.map((declaration) => declaration.name));
    expect(Object.keys(COVERED_ELSEWHERE).filter((name) => !names.has(name))).toEqual([]);
  });
});
