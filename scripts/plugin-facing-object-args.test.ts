import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * Guard: a plugin-facing function or method takes ONE typed object, never two
 * or more positional parameters.
 *
 * `@checkstack/backend-api` is the contract every backend plugin compiles
 * against. A positional signature cannot grow (a new option is a breaking
 * change for every caller), an object one can. So this test walks everything the
 * package root exports (functions, class methods, and the methods and function
 * properties of every exported interface, type and service value) and fails on a
 * declaration with more than one parameter that is not on the list below.
 *
 * The list is DESIGN DEBT with an owner, not a license: each entry names the
 * work package that reshapes it. Remove the entry in the same change that fixes
 * the signature; the "stale entry" test fails when an entry no longer matches
 * anything.
 */
const ROOT = path.join(import.meta.dir, "..");
/**
 * The plugin-facing roots the guard walks: the foundation contract and the
 * health-check contract package (strategies, collectors and the incremental
 * aggregation helpers live there, not in `@checkstack/backend-api`).
 */
const FOUNDATION_ENTRIES = [
  "core/backend-api",
  // Queue and cache: the Queue / QueuePlugin / CacheProvider / CachePlugin / manager
  // contracts and the CachedScope helper every plugin calls.
  "core/queue-api",
  "core/cache-api",
  "core/cache-utils",
];

/**
 * EVERY `*-backend-api` package is a plugin-facing contract (extension points,
 * hooks, strategy and provider interfaces): derived from the folder, so a new
 * contract package is covered the day it exists (the earlier hand-kept list
 * silently skipped new ones).
 */
const ENTRIES = [
  ...FOUNDATION_ENTRIES,
  ...[...new Bun.Glob("core/*-backend-api/package.json").scanSync({ cwd: ROOT })]
    .map((manifest) => path.dirname(manifest))
    .toSorted(),
]
  .filter((dir) => existsSync(path.join(ROOT, dir, "src/index.ts")))
  .map((dir) => ({
    entry: path.join(ROOT, dir, "src/index.ts"),
    tsconfig: `${dir}/tsconfig.json`,
  }));

/** Declarations that may stay positional, keyed `<file>#<name>`. */
const ALLOWED: Record<string, string> = {
  // Standard shapes that every TypeScript developer already knows.
  "core/backend-api/src/types.ts#fetch": "the platform `fetch` signature",
  "core/common/src/logger.ts#info": "logger: message + optional context",
  "core/common/src/logger.ts#warn": "logger: message + optional context",
  "core/common/src/logger.ts#error": "logger: message + optional context",
  "core/common/src/logger.ts#debug": "logger: message + optional context",
  "core/backend-api/src/event-bus-types.ts#HookListener":
    "a hook listener is `(payload, meta?)`: the payload first, the envelope metadata object second",
  "core/common/src/schema-utils.ts#toJsonSchema":
    "one schema plus an options bag (`{ io }`); the options bag can grow",
  "core/gitops-backend-api/src/scraper.ts#FetchFn":
    "the platform `fetch` signature (input, init), injected so a scraper can be tested",
  "core/common/src/assertions/evaluate.ts#worseVerdict":
    "a symmetric comparison of two verdicts",
};

/** Third-party and TypeScript lib declarations are not ours to reshape. */
const isOwnSource = (file: string): boolean =>
  !file.includes("/node_modules/") && file.startsWith(ROOT + path.sep);

function findPositionalDeclarationsOf({
  entry: ENTRY,
  tsconfig,
}: {
  entry: string;
  tsconfig: string;
}): Map<string, string> {
  const configPath = path.join(ROOT, tsconfig);
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    path.dirname(configPath),
  );
  const program = ts.createProgram([ENTRY], {
    ...parsed.options,
    noEmit: true,
  });
  const checker = program.getTypeChecker();
  const entry = program.getSourceFile(ENTRY);
  if (!entry) throw new Error(`cannot load ${ENTRY}`);
  const moduleSymbol = checker.getSymbolAtLocation(entry);
  if (!moduleSymbol) throw new Error(`${ENTRY} has no exports`);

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

  for (const exported of checker.getExportsOfModule(moduleSymbol)) {
    const symbol =
      exported.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(exported)
        : exported;
    for (const declaration of symbol.declarations ?? []) {
      visitDeclaration(declaration, exported.name);
    }
  }
  return found;
}

function findPositionalDeclarations(): Map<string, string> {
  const merged = new Map<string, string>();
  for (const entry of ENTRIES) {
    for (const [key, signature] of findPositionalDeclarationsOf(entry)) {
      merged.set(key, signature);
    }
  }
  return merged;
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
