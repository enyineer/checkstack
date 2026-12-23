import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * Guard: a plugin-facing function or method takes ONE typed object, never two
 * or more positional parameters.
 *
 * A positional signature cannot grow (a new option is a breaking change for
 * every caller), an object one can. So this test walks what the contract
 * packages export (functions, class methods, and the methods and function
 * properties of every exported interface, type and service value) and fails on
 * a declaration with more than one parameter.
 *
 * The exceptions below are shapes every TypeScript developer already knows, or
 * `(subject, options)` pairs, each with its reason. The "stale entry" test
 * fails when one no longer matches anything.
 */
const ROOT = path.join(import.meta.dir, "..");
/**
 * The contract packages: every exported function, method and function-valued
 * property. Derived from the folder, so a new contract package is covered the
 * day it exists. `queue-api` and `cache-api` hold the provider contracts,
 * `cache-utils` the scope helpers every plugin calls.
 */
const CONTRACTS =
  "{core,plugins}/{*-backend-api,backend-api,queue-api,cache-api,cache-utils}/package.json";
/**
 * The shared packages mix contract with pure helpers (`clamp(value, max)`), so
 * here only what a plugin declares or names something with is checked: the
 * `define*`, `create*` and `qualify*` functions.
 */
const SHARED = "{core,plugins}/{*-common,common,frontend-api}/package.json";
const FACTORY = /^(define|create|qualify)[A-Z]/;

const ENTRIES = [
  ...[CONTRACTS, SHARED].flatMap((pattern) =>
    [...new Bun.Glob(pattern).scanSync({ cwd: ROOT })].map((manifest) => ({
      dir: path.dirname(manifest),
      factoriesOnly: pattern === SHARED,
    })),
  ),
]
  .toSorted((a, b) => a.dir.localeCompare(b.dir))
  .map(({ dir, factoriesOnly }) => ({
    entry: path.join(ROOT, dir, "src/index.ts"),
    factoriesOnly,
  }))
  .filter(({ entry }) => existsSync(entry));

/** Declarations that may stay positional, keyed `<file>#<name>`. */
const ALLOWED: Record<string, string> = {
  // Standard shapes that every TypeScript developer already knows.
  "core/common/src/logger.ts#info": "logger: message + optional context",
  "core/common/src/logger.ts#warn": "logger: message + optional context",
  "core/common/src/logger.ts#error": "logger: message + optional context",
  "core/common/src/logger.ts#debug": "logger: message + optional context",
  "core/backend-api/src/event-bus-types.ts#HookListener":
    "a hook listener is `(payload, meta?)`: the payload first, the envelope metadata object second",
  "core/gitops-backend-api/src/scraper.ts#FetchFn":
    "the platform `fetch` signature (input, init), injected so a scraper can be tested",
  // `(subject, options)`: the type of the options follows from the first
  // argument, and the options object is the part that grows.
  "core/common/src/field.ts#defineForm": "a zod schema, then the form around it",
  "core/frontend-api/src/plugin.ts#createSlotExtension":
    "a slot reference, then the extension its type checks",
  "core/frontend-api/src/plugin.ts#defineMetadataExtension":
    "a slot reference, then the extension its type checks",
  "core/frontend-api/src/registered-context.ts#createRegisteredContext":
    "React's `createContext(default)` with the registry key in front",
};

/** Third-party and TypeScript lib declarations are not ours to reshape. */
const isOwnSource = (file: string): boolean =>
  !file.includes("/node_modules/") && file.startsWith(ROOT + path.sep);

function findPositionalDeclarations(): Map<string, string> {
  // One program for all entries: the packages import each other's source, so a
  // program per package would check the same files again and again.
  const program = ts.createProgram(
    ENTRIES.map(({ entry }) => entry),
    {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowImportingTsExtensions: true,
      types: ["bun"],
      typeRoots: [path.join(ROOT, "node_modules/@types")],
    },
  );
  const checker = program.getTypeChecker();
  const found = new Map<string, string>();
  const seenNodes = new Set<ts.Node>();
  const seenTypes = new Set<ts.Type>();

  const nameOf = (node: ts.Node, fallback: string): string => {
    const named = ts.getNameOfDeclaration(node as ts.Declaration);
    if (named) return named.getText();
    const parent = node.parent;
    if (parent) {
      const parentName = ts.getNameOfDeclaration(parent as ts.Declaration);
      if (parentName) return parentName.getText();
    }
    return fallback;
  };

  const record = (
    node: ts.Node,
    params: readonly ts.ParameterDeclaration[],
    fallback: string,
  ): void => {
    if (seenNodes.has(node)) return;
    seenNodes.add(node);
    const file = node.getSourceFile().fileName;
    if (!isOwnSource(file) || params.length <= 1) return;
    const key = `${path.relative(ROOT, file)}#${nameOf(node, fallback)}`;
    const signature = params.map((param) => param.name.getText()).join(", ");
    found.set(key, `${key}(${signature})`);
  };

  const walkType = (type: ts.Type, label: string, depth: number): void => {
    if (depth > 3 || seenTypes.has(type)) return;
    seenTypes.add(type);
    for (const signature of type.getCallSignatures()) {
      const declaration = signature.declaration;
      if (declaration && ts.isFunctionLike(declaration)) {
        record(declaration, declaration.parameters, label);
      }
    }
    for (const property of type.getProperties()) {
      for (const declaration of property.declarations ?? []) {
        if (
          ts.isMethodSignature(declaration) ||
          ts.isMethodDeclaration(declaration)
        ) {
          record(declaration, declaration.parameters, property.name);
        } else if (
          ts.isPropertySignature(declaration) ||
          ts.isPropertyAssignment(declaration)
        ) {
          walkType(
            checker.getTypeOfSymbolAtLocation(property, declaration),
            property.name,
            depth + 1,
          );
        }
      }
    }
  };

  const visitDeclaration = (declaration: ts.Node, label: string): void => {
    if (ts.isFunctionDeclaration(declaration) && declaration.name) {
      record(declaration, declaration.parameters, label);
    } else if (ts.isVariableDeclaration(declaration)) {
      const initializer = declaration.initializer;
      if (
        initializer &&
        (ts.isArrowFunction(initializer) ||
          ts.isFunctionExpression(initializer))
      ) {
        record(declaration, initializer.parameters, label);
      } else {
        walkType(checker.getTypeAtLocation(declaration), label, 0);
      }
    } else if (ts.isClassDeclaration(declaration)) {
      for (const member of declaration.members) {
        const flags = ts.getCombinedModifierFlags(member as ts.Declaration);
        const hidden =
          (flags & ts.ModifierFlags.Private) !== 0 ||
          (flags & ts.ModifierFlags.Protected) !== 0;
        if (hidden) continue;
        if (ts.isMethodDeclaration(member)) {
          record(member, member.parameters, label);
        } else if (ts.isConstructorDeclaration(member)) {
          record(member, member.parameters, `${label}.constructor`);
        }
      }
    } else if (
      ts.isInterfaceDeclaration(declaration) ||
      ts.isTypeAliasDeclaration(declaration)
    ) {
      walkType(checker.getTypeAtLocation(declaration), label, 0);
    }
  };

  for (const { entry, factoriesOnly } of ENTRIES) {
    const source = program.getSourceFile(entry);
    const moduleSymbol = source && checker.getSymbolAtLocation(source);
    if (!moduleSymbol) throw new Error(`${entry} has no exports`);
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      if (factoriesOnly && !FACTORY.test(exported.name)) continue;
      const symbol =
        exported.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(exported)
          : exported;
      for (const declaration of symbol.declarations ?? []) {
        visitDeclaration(declaration, exported.name);
      }
    }
  }
  return found;
}

describe("plugin-facing contract: one typed object per call", () => {
  const found = findPositionalDeclarations();

  it("exports no function or method with two or more positional parameters", () => {
    const offenders = [...found.entries()]
      .filter(([key]) => !(key in ALLOWED))
      .map(([, signature]) => signature)
      .sort();
    expect(offenders).toEqual([]);
  });

  it("keeps no stale entry in the allow-list", () => {
    const stale = Object.keys(ALLOWED).filter((key) => !found.has(key));
    expect(stale).toEqual([]);
  });
});
