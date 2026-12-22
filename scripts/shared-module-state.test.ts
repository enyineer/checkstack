import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import ts from "typescript";
import { FEDERATION_SHARED } from "../core/frontend-api/src/federation-shared";

/**
 * Guard: no state that only ONE copy of a package can see.
 *
 * A plugin can run its own copy of a contract package: bundled into its
 * frontend remote, or shipped inside its tarball. State held in a plain module
 * variable is then split in two, silently. That is how a `secret()` field of an
 * installed plugin was stored in plain text: the plugin registered the marker
 * in its own `configRegistry` and the platform looked in another one.
 *
 * So, in every package a plugin compiles against:
 *
 * - a module-level mutable value is `sharedState(...)`, or carries a
 *   `@perCopy <reason>` note saying why a separate copy is harmless (a cache, a
 *   counter);
 * - a React context is `createRegisteredContext(...)`;
 * - a class used with `instanceof` recognizes instances of another copy
 *   (`isBrandedInstance`).
 *
 * `@checkstack/frontend-api` is a Module Federation singleton (the host's copy
 * is the only one), so the first two do not apply to it. That is read from
 * `FEDERATION_SHARED`, not listed here.
 */
const ROOT = path.join(import.meta.dir, "..");
const FEDERATED = new Set(Object.keys(FEDERATION_SHARED));
const FOUNDATION =
  /^@checkstack\/(common|backend-api|frontend-api|ui|sdk|drizzle-helper|healthcheck-execution|template-engine)$/;
const CONTRACT = /-(api|common|utils)$/;

interface Package {
  name: string;
  dir: string;
}

function packages(): Package[] {
  const result: Package[] = [];
  const dependedOn = new Set<string>();
  for (const base of ["core", "plugins"]) {
    for (const entry of readdirSync(path.join(ROOT, base))) {
      const manifest = path.join(ROOT, base, entry, "package.json");
      if (!existsSync(manifest)) continue;
      const pkg = JSON.parse(readFileSync(manifest, "utf8")) as {
        name: string;
        dependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
        checkstack?: { type?: string };
      };
      result.push({ name: pkg.name, dir: path.join(base, entry) });
      // Tooling is bundled into no plugin: the dev server serves the built-in
      // frontends as the host does, one copy each.
      if (pkg.checkstack?.type === "tooling") continue;
      for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) {
        dependedOn.add(dep);
      }
    }
  }
  // A frontend package other packages import (the session, the signals) is
  // bundled into each of them too.
  return result.filter(
    ({ name }) =>
      FOUNDATION.test(name) ||
      CONTRACT.test(name) ||
      (name.endsWith("-frontend") && dependedOn.has(name)),
  );
}

interface Source {
  file: string;
  pkg: Package;
  sf: ts.SourceFile;
}

function sourcesOf(pkgs: readonly Package[]): Source[] {
  return pkgs.flatMap((pkg) =>
    [...new Glob(`${pkg.dir}/src/**/*.{ts,tsx}`).scanSync({ cwd: ROOT })]
      .filter((file) => !/\.(test|stories|testing|worker)\.|\.d\.ts$|\/generated\/|test-support/.test(file))
      .map((file) => ({
        file,
        pkg,
        sf: ts.createSourceFile(
          file,
          readFileSync(path.join(ROOT, file), "utf8"),
          ts.ScriptTarget.Latest,
          true,
          file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
        ),
      })),
  );
}

const at = ({ source, node }: { source: Source; node: ts.Node }): string =>
  `${source.file}:${source.sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;

/** Whether an initializer creates a value code can later change. */
function isMutable({
  declaration,
  isConst,
}: {
  declaration: ts.VariableDeclaration;
  isConst: boolean;
}): boolean {
  if (!isConst) return true;
  let init = declaration.initializer;
  while (init && (ts.isAsExpression(init) || ts.isSatisfiesExpression(init))) init = init.expression;
  if (!init) return false;
  if (ts.isNewExpression(init)) {
    const type = init.expression.getText();
    if (!/^(Map|Set|WeakMap|WeakSet|AsyncLocalStorage|EventTarget)$/.test(type)) return false;
    // A lookup table filled at creation is a constant when typed read-only or
    // built from entries.
    if ((init.arguments?.length ?? 0) > 0) return false;
    return !/^Readonly(Map|Set)\b/.test(declaration.type?.getText() ?? "");
  }
  if (ts.isCallExpression(init)) {
    return /^z\.registry$/.test(init.expression.getText());
  }
  if (ts.isArrayLiteralExpression(init)) {
    return init.elements.length === 0 && !/^readonly\b/.test(declaration.type?.getText() ?? "");
  }
  return false;
}

const hasNote = (statement: ts.Statement): boolean =>
  /@perCopy\s+\S/.test(statement.getFullText().slice(0, statement.getLeadingTriviaWidth()));

const pkgs = packages();
const sources = sourcesOf(pkgs);

describe("module state every copy of a package shares", () => {
  it("covers the contract packages", () => {
    const names = pkgs.map(({ name }) => name);
    for (const expected of [
      "@checkstack/common",
      "@checkstack/backend-api",
      "@checkstack/healthcheck-backend-api",
      "@checkstack/ui",
      "@checkstack/signal-frontend",
    ]) {
      expect(names).toContain(expected);
    }
  });

  it("declares module-level state with sharedState or explains why a copy is fine", () => {
    const hits: string[] = [];
    for (const source of sources) {
      if (FEDERATED.has(source.pkg.name)) continue;
      for (const statement of source.sf.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        if (statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) continue;
        const isConst = (statement.declarationList.flags & ts.NodeFlags.Const) !== 0;
        for (const declaration of statement.declarationList.declarations) {
          if (!isMutable({ declaration, isConst }) || hasNote(statement)) continue;
          hits.push(
            `${at({ source, node: declaration })} ${declaration.name.getText()}: use sharedState({ key, create }), or add "/** @perCopy <reason> */" when each copy may keep its own.`,
          );
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("creates React contexts through createRegisteredContext", () => {
    const hits: string[] = [];
    for (const source of sources) {
      if (FEDERATED.has(source.pkg.name)) continue;
      const visit = (node: ts.Node): void => {
        if (
          ts.isCallExpression(node) &&
          /^(React\.)?createContext$/.test(node.expression.getText())
        ) {
          hits.push(
            `${at({ source, node })}: use createRegisteredContext("<package>.<Name>", default), or a provider of the host is invisible to a plugin's copy.`,
          );
        }
        ts.forEachChild(node, visit);
      };
      visit(source.sf);
    }
    expect(hits).toEqual([]);
  });

  it("brands every contract class that is checked with instanceof", () => {
    const classes = new Map<string, { source: Source; node: ts.ClassDeclaration }>();
    for (const source of sources) {
      for (const statement of source.sf.statements) {
        if (
          ts.isClassDeclaration(statement) &&
          statement.name &&
          statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        ) {
          classes.set(statement.name.text, { source, node: statement });
        }
      }
    }
    const used = new Set<string>();
    for (const file of new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT })) {
      if (/\.test\.|\/generated\//.test(file)) continue;
      const text = readFileSync(path.join(ROOT, file), "utf8");
      for (const match of text.matchAll(/instanceof\s+(\w+)/g)) used.add(match[1]!);
    }
    const hits: string[] = [];
    for (const [name, { source, node }] of classes) {
      if (FEDERATED.has(source.pkg.name) || !used.has(name)) continue;
      const branded = node.members.some(
        (member) =>
          ts.isMethodDeclaration(member) &&
          member.name.getText() === "[Symbol.hasInstance]" &&
          /isBrandedInstance/.test(member.getText()),
      );
      if (!branded) {
        hits.push(
          `${at({ source, node })} ${name}: instanceof is false for an instance made by another copy. Brand it with isBrandedInstance.`,
        );
      }
    }
    expect(hits).toEqual([]);
  });
});
