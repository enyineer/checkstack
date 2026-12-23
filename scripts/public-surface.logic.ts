import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { publicApiPackages } from "../core/scripts/src/api-report/generate";

/**
 * Who uses which public export, and which exports a plugin author has no use
 * for. See `scripts/public-surface.test.ts` for the rule.
 */

/** `@checkstack/x` or `@checkstack/x/sub` -> export name -> importing packages. */
export type Usage = Map<string, Map<string, Set<string>>>;

/** One import, re-export or namespace access of an `@checkstack/*` name. */
export interface NameUse {
  specifier: string;
  name: string;
}

const isOwn = (specifier: string): boolean => specifier.startsWith("@checkstack/");

const textOfName = (node: ts.Node): string | undefined =>
  ts.isIdentifier(node) || ts.isStringLiteral(node) ? node.text : undefined;

/**
 * Every `@checkstack/*` name a file takes: named and namespace imports,
 * re-exports, `import("...").Name` types and dynamic imports. `export *` and a
 * dynamic import whose result escapes are reported as the name `*`.
 */
export function namesUsedBy({ file, source }: { file: string; source: string }): NameUse[] {
  if (!source.includes("@checkstack/")) return [];
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.ESNext, true);
  const uses: NameUse[] = [];
  const add = (specifier: string, name: string | undefined): void => {
    if (name !== undefined && isOwn(specifier)) uses.push({ specifier, name });
  };
  /** Local name of a namespace object -> its module. */
  const namespaces = new Map<string, string>();
  const addBinding = (specifier: string, name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) namespaces.set(name.text, specifier);
    else {
      for (const element of name.elements) {
        if (ts.isBindingElement(element)) {
          add(specifier, textOfName(element.propertyName ?? element.name));
        }
      }
    }
  };
  const addDynamicImport = (specifier: string, call: ts.Node): void => {
    let parent = call.parent;
    while (ts.isAwaitExpression(parent) || ts.isParenthesizedExpression(parent)) {
      parent = parent.parent;
    }
    if (ts.isVariableDeclaration(parent)) return addBinding(specifier, parent.name);
    if (ts.isPropertyAccessExpression(parent)) {
      if (parent.name.text !== "then") return add(specifier, parent.name.text);
      const callback = ts.isCallExpression(parent.parent) && parent.parent.arguments[0];
      const parameter =
        callback && ts.isArrowFunction(callback) ? callback.parameters[0] : undefined;
      if (parameter) return addBinding(specifier, parameter.name);
    }
    add(specifier, "*");
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      const bindings = node.importClause?.namedBindings;
      if (node.importClause?.name) add(specifier, "default");
      if (bindings && ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, specifier);
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          add(specifier, textOfName(element.propertyName ?? element.name));
        }
      }
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const specifier = node.moduleSpecifier.text;
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const element of node.exportClause.elements) {
          add(specifier, textOfName(element.propertyName ?? element.name));
        }
      } else add(specifier, "*");
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      let first = node.qualifier;
      while (first && ts.isQualifiedName(first)) first = first.left;
      add(node.argument.literal.text, first ? first.text : "*");
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      addDynamicImport(node.arguments[0].text, node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (namespaces.size === 0) return uses;

  const visitAccess = (node: ts.Node): void => {
    const [object, member] = ts.isPropertyAccessExpression(node)
      ? [node.expression, node.name]
      : ts.isQualifiedName(node)
        ? [node.left, node.right]
        : [undefined, undefined];
    const specifier = object && ts.isIdentifier(object) && namespaces.get(object.text);
    if (specifier && member) add(specifier, member.text);
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isIdentifier(node.initializer) &&
      ts.isObjectBindingPattern(node.name)
    ) {
      const from = namespaces.get(node.initializer.text);
      if (from) addBinding(from, node.name);
    }
    ts.forEachChild(node, visitAccess);
  };
  visitAccess(sourceFile);
  return uses;
}

/** The `@checkstack/*` names imported by the code blocks of a guide or a template. */
export function namesImportedByText({ text }: { text: string }): NameUse[] {
  // Comments first: a brace or a comma in one would end or split the list.
  const code = text.replaceAll(/(?<!\/)\/\/.*$/gm, "");
  return [
    ...code.matchAll(
      /(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["'](@checkstack\/[^"']+)["']/g,
    ),
  ].flatMap((match) =>
    (match[1] ?? "")
      .split(",")
      .map((part) => part.trim().split(/\s/).find((word) => word !== "type") ?? "")
      .filter((name) => name !== "")
      .map((name) => ({ specifier: match[2] ?? "", name })),
  );
}

export interface SurfaceEntry {
  /** `@checkstack/common` or `@checkstack/ui/code-editor`. */
  specifier: string;
  /** Absolute entry file. */
  file: string;
}

export interface PublicName {
  specifier: string;
  name: string;
  /** Repo-relative file of the declaration. */
  file: string;
  line: number;
  /** The reason given with `@public <reason>`, if any. */
  reason?: string;
  kind: string;
}

const keyOf = ({ specifier, name }: { specifier: string; name: string }): string =>
  `${specifier}#${name}`;

/**
 * The public names no plugin author needs: not used by a plugin, not shown in a
 * guide or template, not part of the declaration of a name that is, and without
 * a `@public <reason>` tag.
 *
 * "Part of the declaration" is followed through the source: the parameter and
 * return types of a function, the members of an interface, the schemas a
 * contract is built from, and the type inferred from such a schema.
 */
export function findUnneededNames({
  root,
  entries,
  isNeeded,
}: {
  root: string;
  entries: readonly SurfaceEntry[];
  isNeeded: (args: { specifier: string; name: string }) => boolean;
}): PublicName[] {
  return inspectSurface({ root, entries, isNeeded }).unneeded;
}

/** {@link findUnneededNames}, with every value the entries export. */
function inspectSurface({
  root,
  entries,
  isNeeded,
}: {
  root: string;
  entries: readonly SurfaceEntry[];
  isNeeded: (args: { specifier: string; name: string }) => boolean;
}): { unneeded: PublicName[]; publicValues: { specifier: string; name: string }[] } {
  const program = ts.createProgram(
    entries.map((entry) => entry.file),
    {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.Preserve,
      noEmit: true,
      skipLibCheck: true,
      allowImportingTsExtensions: true,
      resolveJsonModule: true,
      strict: true,
      types: [],
    },
  );
  const checker = program.getTypeChecker();
  const target = (symbol: ts.Symbol): ts.Symbol =>
    symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;

  /** Declared symbol -> the public names it is exported as. */
  const publicNames = new Map<ts.Symbol, { specifier: string; name: string }[]>();
  for (const { specifier, file } of entries) {
    const sourceFile = program.getSourceFile(file);
    const module = sourceFile && checker.getSymbolAtLocation(sourceFile);
    if (!module) continue; // a script entry (the Tailwind preset) exports no typed names
    for (const exported of checker.getExportsOfModule(module)) {
      const symbol = target(exported);
      const declaration = symbol.declarations?.[0];
      if (!declaration || declaration.getSourceFile().fileName.includes("/node_modules/")) continue;
      publicNames.set(symbol, [
        ...(publicNames.get(symbol) ?? []),
        { specifier, name: exported.name },
      ]);
    }
  }

  const reasonOf = (symbol: ts.Symbol): string | undefined => {
    for (const declaration of symbol.declarations ?? []) {
      for (const tag of ts.getJSDocTags(declaration)) {
        if (tag.tagName.text !== "public") continue;
        const text = ts.getTextOfJSDocComment(tag.comment)?.trim();
        if (text) return text.split(/\s+/).join(" ");
      }
    }
    return undefined;
  };

  const needed = new Set<ts.Symbol>();
  const queue: ts.Symbol[] = [];
  const keep = (symbol: ts.Symbol): void => {
    if (needed.has(symbol)) return;
    needed.add(symbol);
    queue.push(symbol);
  };
  /** Symbols whose declaration is `z.infer<typeof X>` (or `z.input`, `z.output`), by X. */
  const inferredFrom = new Map<ts.Symbol, ts.Symbol[]>();
  for (const symbol of publicNames.keys()) {
    for (const declaration of symbol.declarations ?? []) {
      if (!ts.isTypeAliasDeclaration(declaration)) continue;
      const visit = (node: ts.Node): void => {
        if (ts.isTypeQueryNode(node) && ts.isIdentifier(node.exprName)) {
          const found = checker.getSymbolAtLocation(node.exprName);
          if (found) {
            const source = target(found);
            inferredFrom.set(source, [...(inferredFrom.get(source) ?? []), symbol]);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(declaration.type);
    }
  }

  /** Follows every name in the declared shape; function bodies are not shape. */
  const visitShape = (node: ts.Node): void => {
    if (ts.isBlock(node)) return;
    if (ts.isIdentifier(node)) {
      const found = checker.getSymbolAtLocation(node);
      if (found) keep(target(found));
      return;
    }
    if (ts.isFunctionLike(node) && !node.type) {
      const signature = checker.getSignatureFromDeclaration(node);
      const returned = signature && checker.getReturnTypeOfSignature(signature);
      const symbols = [returned?.aliasSymbol, returned?.symbol];
      for (const type of returned?.aliasTypeArguments ?? []) symbols.push(type.aliasSymbol, type.symbol);
      if (returned?.isUnionOrIntersection()) {
        for (const type of returned.types) symbols.push(type.aliasSymbol, type.symbol);
      }
      for (const symbol of symbols) if (symbol) keep(symbol);
    }
    // An arrow function's expression body is code, not shape.
    if (ts.isArrowFunction(node)) {
      for (const parameter of node.parameters) visitShape(parameter);
      if (node.type) visitShape(node.type);
      return;
    }
    ts.forEachChild(node, visitShape);
  };

  for (const [symbol, names] of publicNames) {
    if (reasonOf(symbol) !== undefined || names.some((name) => isNeeded(name))) keep(symbol);
  }
  for (let symbol = queue.pop(); symbol; symbol = queue.pop()) {
    for (const declaration of symbol.declarations ?? []) {
      if (declaration.getSourceFile().fileName.includes("/node_modules/")) continue;
      visitShape(declaration);
    }
    for (const inferred of inferredFrom.get(symbol) ?? []) keep(inferred);
  }

  const unneeded: PublicName[] = [];
  const seen = new Set<string>();
  for (const [symbol, names] of publicNames) {
    if (needed.has(symbol)) continue;
    const declaration = symbol.declarations?.[0];
    if (!declaration) continue;
    const sourceFile = declaration.getSourceFile();
    for (const { specifier, name } of names) {
      if (seen.has(keyOf({ specifier, name }))) continue;
      seen.add(keyOf({ specifier, name }));
      unneeded.push({
        specifier,
        name,
        kind: ts.SyntaxKind[declaration.kind],
        file: path.relative(root, sourceFile.fileName),
        line: sourceFile.getLineAndCharacterOfPosition(declaration.getStart()).line + 1,
      });
    }
  }
  return {
    unneeded: unneeded.toSorted((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1)),
    publicValues: [...publicNames].flatMap(([symbol, names]) =>
      symbol.flags & ts.SymbolFlags.Value ? names : [],
    ),
  };
}

/** Reads every source file and returns which package uses which public name. */
export function collectUsage({
  root,
  files,
}: {
  root: string;
  files: readonly string[];
}): Usage {
  const usage: Usage = new Map();
  for (const file of files) {
    const source = readFileSync(path.join(root, file), "utf8");
    const consumer = file.startsWith("scripts/") ? "scripts" : file.split("/").slice(0, 2).join("/");
    for (const { specifier, name } of namesUsedBy({ file, source })) {
      const names = usage.get(specifier) ?? new Map<string, Set<string>>();
      usage.set(specifier, names);
      const consumers = names.get(name) ?? new Set<string>();
      names.set(name, consumers);
      consumers.add(consumer);
    }
  }
  return usage;
}

/**
 * What is not a plugin: the processes that host plugins, the repository's own
 * tooling, and the foundation packages those are built from. A name only these
 * take belongs in a `./host` entry.
 */
export const NOT_A_PLUGIN: ReadonlySet<string> = new Set([
  "scripts",
  ...[
    "backend",
    "frontend",
    "satellite",
    "dev-server",
    "scripts",
    "sdk",
    "create-checkstack-plugin",
    "drizzle-helper",
    "eslint-plugin",
    "e2e",
    "screenshots",
    "release",
    "voice-speech-prefetch",
    "backend-api",
    "frontend-api",
    "common",
    "ui",
    "queue-api",
    "cache-api",
    "cache-utils",
    "signal-common",
    "template-engine",
    "ingest-utils",
    "net-probe-utils",
    "healthcheck-execution",
    "test-dom-setup",
    "test-utils-backend",
    "test-utils-frontend",
  ].map((name) => `core/${name}`),
]);

/** `@checkstack/ui/code-editor` -> `@checkstack/ui`. */
const packageOf = (specifier: string): string => specifier.split("/").slice(0, 2).join("/");

/**
 * Whether one consumer makes a name of `specifier` part of the public API.
 *
 * - The UI kit is compiled into every plugin's remote, while `frontend-api` is
 *   shared by the host. So what the kit takes from it, every plugin takes.
 * - The test tools exist for tests, and the host's tests use them as an
 *   author's do.
 */
function makesPublic({
  specifier,
  consumer,
}: {
  specifier: string;
  consumer: string;
}): boolean {
  if (!NOT_A_PLUGIN.has(consumer)) return true;
  if (consumer === "core/ui") return packageOf(specifier) === "@checkstack/frontend-api";
  return packageOf(specifier).startsWith("@checkstack/test-utils-");
}

export interface PublicSurface {
  entries: SurfaceEntry[];
  /** Package name -> repo-relative package directory. */
  directories: Map<string, string>;
  /** The packages that import a name, its own package left out. */
  consumersOf: (args: { specifier: string; name: string }) => string[];
  unneeded: PublicName[];
  /** Every public name that is a value, not only a type. */
  publicValues: { specifier: string; name: string }[];
}

const SKIPPED = /(?:^|\/)(?:node_modules|\.tsbuild|dist)\//;

/** Applies the rule of `scripts/public-surface.test.ts` to the repository. */
export function analyzePublicSurface({ root }: { root: string }): PublicSurface {
  const entries: SurfaceEntry[] = [];
  const directories = new Map<string, string>();
  for (const manifest of new Bun.Glob("{core,plugins}/*/package.json").scanSync({ cwd: root })) {
    const directory = path.dirname(manifest);
    for (const pkg of publicApiPackages({ packageDirs: [path.join(root, directory)] })) {
      directories.set(pkg.name, directory);
      // The SDK is what people write scripts with. No package here imports it.
      if (pkg.name === "@checkstack/sdk") continue;
      for (const { subpath, file } of pkg.entries) {
        entries.push({ specifier: path.posix.join(pkg.name, subpath), file });
      }
    }
  }

  const usage = collectUsage({
    root,
    files: [...new Bun.Glob("{core,plugins}/*").scanSync({ cwd: root, onlyFiles: false }), "scripts"]
      .flatMap((directory) =>
        [
          ...new Bun.Glob("*.{ts,tsx}").scanSync({ cwd: path.join(root, directory) }),
          ...new Bun.Glob("{src,stories,tests,test,e2e,lib,scripts,specs,.storybook}/**/*.{ts,tsx}").scanSync({
            cwd: path.join(root, directory),
          }),
        ].map((file) => `${directory}/${file}`),
      )
      .filter((file) => !SKIPPED.test(file)),
  });

  const documented = new Set<string>();
  const document = ({ specifier, name }: NameUse): void => {
    documented.add(`${specifier}#${name}`);
  };
  for (const pattern of [
    "docs/src/content/docs/**/*.{md,mdx}",
    "core/scripts/src/templates/**/*.hbs",
  ]) {
    for (const file of new Bun.Glob(pattern).scanSync({ cwd: root, dot: true })) {
      for (const use of namesImportedByText({ text: readFileSync(path.join(root, file), "utf8") })) {
        document(use);
      }
    }
  }
  // The kit's stories are its documentation: a component shown there is offered.
  for (const file of new Bun.Glob("core/ui/stories/**/*.{tsx,mdx}").scanSync({ cwd: root })) {
    const text = readFileSync(path.join(root, file), "utf8").replaceAll(
      /(["'])\.\.\/[^"']*\1/g,
      '"@checkstack/ui"',
    );
    for (const { name } of namesImportedByText({ text })) {
      document({ specifier: "@checkstack/ui", name });
      document({ specifier: "@checkstack/ui/code-editor", name });
    }
  }

  const consumersOf = ({ specifier, name }: { specifier: string; name: string }): string[] =>
    [...(usage.get(specifier)?.get(name) ?? [])]
      .filter((consumer) => consumer !== directories.get(packageOf(specifier)))
      .toSorted();
  return {
    entries,
    directories,
    consumersOf,
    ...inspectSurface({
      root,
      entries,
      isNeeded: ({ specifier, name }) =>
        documented.has(`${specifier}#${name}`) ||
        consumersOf({ specifier, name }).some((consumer) => makesPublic({ specifier, consumer })),
    }),
  };
}
