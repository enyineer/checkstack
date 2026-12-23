/**
 * PURE logic of the "slot fillers declare what they read" guard.
 *
 * Every pluggable contribution (a slot filler, a Home section, a system tab, a
 * dashboard widget) declares the contract procedures it reads (`reads` /
 * `optionalReads` on the extension). Hosts mount a contribution only for a
 * caller who may read every procedure in `reads` (`readsGate`), so a section
 * never shows up for a caller who cannot read its content. That only holds if
 * the declaration is complete: this guard follows every registration to the
 * code it renders and runs (its component or lazy `load` target, its metadata
 * hooks, and transitively every component and hook they use, across packages)
 * and fails when it reads a procedure that is not declared.
 *
 * Static and symbol-level (TypeScript AST, no type checker): a declaration's
 * reads are the gate-fused reads lexically inside it
 * (`<client>.<proc>.useGatedQuery(...)` with `<client> = usePluginClient(Api)`,
 * and the `reads:` / `query:` procedure of `useGatedCustomQuery`,
 * `useGatedQueries`, `useGatedInfiniteQuery`, `useAllPagesQuery`), plus the
 * reads of every top-level declaration it references (same module, relative
 * imports and `@checkstack/*` workspace packages, following re-exports).
 * Procedures are named `<Api>.<procedure>`; a contract object
 * (`fooContract.proc`) is mapped to its client definition through
 * `createClientDefinition({ plugin, contract: fooContract })`.
 */

import ts from "typescript";

import { propertyOf } from "./lib/declared-ids";

/** Reads a module set: a file path to its source (undefined when absent). */
export type SourceReader = (path: string) => string | undefined;

export interface SlotReadViolation {
  file: string;
  line: number;
  extension: string;
  undeclared: string[];
}

interface ModuleInfo {
  path: string;
  sourceFile: ts.SourceFile;
  /** Top-level declarations by name. */
  declarations: Map<string, ts.Node>;
  /** Local name -> imported binding. */
  imports: Map<string, { module: string; name: string }>;
  /** Exported name -> local name (or re-export). */
  exports: Map<string, { local?: string; module?: string; name?: string }>;
  /** `export * from` targets. */
  starExports: string[];
}

const REGISTRATION_CALLS = new Set([
  "createSlotExtension",
  "defineMetadataExtension",
  "defineHeadless",
  "defineDashboardWidget",
  "defineSystemTab",
  "defineSystemTabSection",
  "defineOptionsResolverExtension",
  "defineDashboardDataSource",
]);
const SCOPE_METHODS = new Set(["slot", "metadata", "headless", "dashboardWidget"]);
const CUSTOM_READS = new Set([
  "useGatedCustomQuery",
  "useGatedQueries",
  "useGatedInfiniteQuery",
]);

export class SlotReadsAnalyzer {
  private readonly modules = new Map<string, ModuleInfo | null>();
  private readonly reads = new Map<string, Set<string>>();
  private readonly visiting = new Set<string>();

  constructor(
    private readonly options: {
      read: SourceReader;
      /** `@checkstack/<name>` -> package directory (e.g. `core/problems-common`). */
      packages: ReadonlyMap<string, string>;
      /** Contract object name -> client definition name (`problemsContract` -> `ProblemsApi`). */
      contractToApi: ReadonlyMap<string, string>;
    },
  ) {}

  /** Resolve a module specifier from a file to a source path, if it is ours. */
  resolve({ from, specifier }: { from: string; specifier: string }): string | undefined {
    let base: string | undefined;
    if (specifier.startsWith(".")) {
      const dir = from.split("/").slice(0, -1);
      for (const part of specifier.split("/")) {
        if (part === ".") continue;
        if (part === "..") dir.pop();
        else dir.push(part);
      }
      base = dir.join("/").replace(/\.js$/, "");
    } else {
      const dir = this.options.packages.get(specifier);
      if (!dir) return undefined;
      base = `${dir}/src/index`;
    }
    for (const candidate of [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}/index.ts`,
      `${base}/index.tsx`,
    ]) {
      if (/\.tsx?$/.test(candidate) && this.options.read(candidate) !== undefined) {
        return candidate;
      }
    }
    return undefined;
  }

  module(path: string): ModuleInfo | null {
    const cached = this.modules.get(path);
    if (cached !== undefined) return cached;
    const source = this.options.read(path);
    if (source === undefined) {
      this.modules.set(path, null);
      return null;
    }
    const sourceFile = ts.createSourceFile(
      path,
      source,
      ts.ScriptTarget.Latest,
      true,
      path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const info: ModuleInfo = {
      path,
      sourceFile,
      declarations: new Map(),
      imports: new Map(),
      exports: new Map(),
      starExports: [],
    };
    for (const statement of sourceFile.statements) {
      const exported =
        ts.canHaveModifiers(statement) &&
        (ts.getModifiers(statement) ?? []).some(
          (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
        );
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
        const target = this.resolve({ from: path, specifier: statement.moduleSpecifier.text });
        const bindings = statement.importClause?.namedBindings;
        if (target && bindings && ts.isNamedImports(bindings)) {
          for (const element of bindings.elements) {
            info.imports.set(element.name.text, {
              module: target,
              name: (element.propertyName ?? element.name).text,
            });
          }
        }
        continue;
      }
      if (ts.isExportDeclaration(statement)) {
        const target =
          statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)
            ? this.resolve({ from: path, specifier: statement.moduleSpecifier.text })
            : undefined;
        if (!statement.exportClause) {
          if (target) info.starExports.push(target);
        } else if (ts.isNamedExports(statement.exportClause)) {
          for (const element of statement.exportClause.elements) {
            const original = (element.propertyName ?? element.name).text;
            info.exports.set(
              element.name.text,
              statement.moduleSpecifier
                ? target
                  ? { module: target, name: original }
                  : {}
                : { local: original },
            );
          }
        }
        continue;
      }
      const names: string[] = [];
      if (
        (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) &&
        statement.name
      ) {
        names.push(statement.name.text);
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
        }
      }
      for (const name of names) {
        info.declarations.set(name, statement);
        if (exported) info.exports.set(name, { local: name });
      }
    }
    this.modules.set(path, info);
    return info;
  }

  /** The declaration node an exported name of a module resolves to. */
  resolveExport({
    path,
    name,
    depth = 0,
  }: {
    path: string;
    name: string;
    depth?: number;
  }): { module: ModuleInfo; node: ts.Node } | undefined {
    if (depth > 12) return undefined;
    const info = this.module(path);
    if (!info) return undefined;
    const entry = info.exports.get(name);
    if (entry?.local) {
      return this.resolveLocal({ module: info, name: entry.local, depth: depth + 1 });
    }
    if (entry?.module && entry.name) {
      return this.resolveExport({ path: entry.module, name: entry.name, depth: depth + 1 });
    }
    for (const star of info.starExports) {
      const found = this.resolveExport({ path: star, name, depth: depth + 1 });
      if (found) return found;
    }
    return undefined;
  }

  /**
   * `Api.proc` keys of a `reads` array's elements. A spread of an exported
   * read list (`...resourceManagedByReads`, declared next to the component that
   * reads them) contributes that list's elements, resolved in its own module.
   */
  declaredKeys({
    module,
    elements,
    clients,
    depth = 0,
  }: {
    module: ModuleInfo;
    elements: readonly ts.Expression[];
    clients: ReadonlyMap<string, string>;
    depth?: number;
  }): string[] {
    const keys: string[] = [];
    for (const element of elements) {
      if (ts.isSpreadElement(element) && ts.isIdentifier(element.expression) && depth < 6) {
        const target = this.resolveLocal({ module, name: element.expression.text, depth: 0 });
        const list = target && arrayInitializer({ node: target.node, name: element.expression.text });
        if (target && list) {
          keys.push(
            ...this.declaredKeys({
              module: target.module,
              elements: list.elements,
              clients: this.moduleClients(target.module),
              depth: depth + 1,
            }),
          );
        }
        continue;
      }
      const key = this.procedureKey({ module, expression: element, clients });
      if (key) keys.push(key);
    }
    return keys;
  }

  private resolveLocal({
    module,
    name,
    depth,
  }: {
    module: ModuleInfo;
    name: string;
    depth: number;
  }): { module: ModuleInfo; node: ts.Node } | undefined {
    const node = module.declarations.get(name);
    if (node) return { module, node };
    const imported = module.imports.get(name);
    if (imported) {
      return this.resolveExport({ path: imported.module, name: imported.name, depth: depth + 1 });
    }
    return undefined;
  }

  /** The original (exported) name an identifier of a module refers to. */
  private originalName({ module, name }: { module: ModuleInfo; name: string }): string {
    return module.imports.get(name)?.name ?? name;
  }

  /** `Api.proc` of a procedure expression (`fooContract.x`, `FooApi.contract.x`, `client.x.procedure`). */
  procedureKey({
    module,
    expression,
    clients,
  }: {
    module: ModuleInfo;
    expression: ts.Expression;
    clients: ReadonlyMap<string, string>;
  }): string | undefined {
    if (!ts.isPropertyAccessExpression(expression)) return undefined;
    const proc = expression.name.text;
    const target = expression.expression;
    if (ts.isIdentifier(target)) {
      const original = this.originalName({ module, name: target.text });
      const api = this.options.contractToApi.get(original);
      if (api) return `${api}.${proc}`;
      const client = clients.get(target.text);
      if (client) return `${client}.${proc}`;
      return undefined;
    }
    if (ts.isPropertyAccessExpression(target)) {
      // FooApi.contract.proc
      if (target.name.text === "contract" && ts.isIdentifier(target.expression)) {
        return `${this.originalName({ module, name: target.expression.text })}.${proc}`;
      }
      // client.proc.procedure
      if (proc === "procedure" && ts.isIdentifier(target.expression)) {
        const client = clients.get(target.expression.text);
        if (client) return `${client}.${target.name.text}`;
      }
    }
    return undefined;
  }

  /** `client` variable -> Api name, for `usePluginClient(Api)` bindings in a subtree. */
  private clientsIn({ module, node }: { module: ModuleInfo; node: ts.Node }): Map<string, string> {
    const clients = new Map<string, string>();
    const visit = (child: ts.Node): void => {
      if (
        ts.isVariableDeclaration(child) &&
        ts.isIdentifier(child.name) &&
        child.initializer &&
        ts.isCallExpression(child.initializer) &&
        ts.isIdentifier(child.initializer.expression) &&
        child.initializer.expression.text === "usePluginClient" &&
        child.initializer.arguments[0] &&
        ts.isIdentifier(child.initializer.arguments[0])
      ) {
        clients.set(
          child.name.text,
          this.originalName({ module, name: child.initializer.arguments[0].text }),
        );
      }
      ts.forEachChild(child, visit);
    };
    visit(node);
    return clients;
  }

  /** Reads lexically inside a node, and the declarations it references. */
  directReads({ module, node }: { module: ModuleInfo; node: ts.Node }): {
    reads: Set<string>;
    references: { module: string; name: string }[];
  } {
    const clients = this.clientsIn({ module, node });
    // A client bound at module level (rare) is visible everywhere.
    for (const [name, api] of this.moduleClients(module)) {
      if (!clients.has(name)) clients.set(name, api);
    }
    const reads = new Set<string>();
    const references: { module: string; name: string }[] = [];
    const visit = (child: ts.Node): void => {
      if (ts.isCallExpression(child)) {
        const callee = child.expression;
        // <client>.<proc>.useGatedQuery(...)
        if (
          ts.isPropertyAccessExpression(callee) &&
          callee.name.text === "useGatedQuery" &&
          ts.isPropertyAccessExpression(callee.expression) &&
          ts.isIdentifier(callee.expression.expression)
        ) {
          const api = clients.get(callee.expression.expression.text);
          if (api) reads.add(`${api}.${callee.expression.name.text}`);
        }
        const name = ts.isIdentifier(callee) ? callee.text : undefined;
        const argument = child.arguments[0];
        if (name && argument && ts.isObjectLiteralExpression(argument)) {
          const field =
            name === "useAllPagesQuery" ? "query" : CUSTOM_READS.has(name) ? "reads" : undefined;
          if (field) {
            const value = objectField({ object: argument, name: field });
            if (value) {
              const key =
                field === "query" && ts.isPropertyAccessExpression(value) && ts.isIdentifier(value.expression)
                  ? (() => {
                      const api = clients.get((value.expression as ts.Identifier).text);
                      return api ? `${api}.${value.name.text}` : undefined;
                    })()
                  : this.procedureKey({ module, expression: value, clients });
              if (key) reads.add(key);
            }
          }
        }
        // import("./x").then((m) => ({ default: m.Y }))
        const lazy = lazyTarget({ call: child });
        if (lazy) {
          const target = this.resolve({ from: module.path, specifier: lazy.specifier });
          if (target) references.push({ module: target, name: lazy.name });
        }
      }
      if (ts.isIdentifier(child) && isReference(child)) {
        if (module.declarations.has(child.text)) {
          references.push({ module: module.path, name: `#local:${child.text}` });
        } else {
          const imported = module.imports.get(child.text);
          if (imported) references.push(imported);
        }
      }
      ts.forEachChild(child, visit);
    };
    visit(node);
    return { reads, references };
  }

  private moduleClientsCache = new Map<string, Map<string, string>>();
  private moduleClients(module: ModuleInfo): Map<string, string> {
    let cached = this.moduleClientsCache.get(module.path);
    if (!cached) {
      cached = new Map();
      for (const statement of module.sourceFile.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const [name, api] of this.clientsIn({ module, node: statement })) {
          cached.set(name, api);
        }
      }
      this.moduleClientsCache.set(module.path, cached);
    }
    return cached;
  }

  /** Every procedure a top-level declaration reads, transitively. */
  readsOf({ module, name }: { module: string; name: string }): Set<string> {
    const info = this.module(module);
    if (!info) return new Set();
    let resolved: { module: ModuleInfo; node: ts.Node } | undefined;
    if (name.startsWith("#local:")) {
      const local = name.slice("#local:".length);
      const node = info.declarations.get(local);
      resolved = node ? { module: info, node } : undefined;
    } else {
      resolved = this.resolveExport({ path: module, name });
    }
    if (!resolved) return new Set();
    return this.readsOfNode(resolved);
  }

  private nodeKey({ module, node }: { module: ModuleInfo; node: ts.Node }): string {
    return `${module.path}@${node.pos}`;
  }

  readsOfNode({ module, node }: { module: ModuleInfo; node: ts.Node }): Set<string> {
    const key = this.nodeKey({ module, node });
    const cached = this.reads.get(key);
    if (cached) return cached;
    if (this.visiting.has(key)) return new Set();
    this.visiting.add(key);
    const { reads, references } = this.directReads({ module, node });
    const all = new Set(reads);
    for (const reference of references) {
      for (const read of this.readsOf(reference)) all.add(read);
    }
    this.visiting.delete(key);
    this.reads.set(key, all);
    return all;
  }

  /** Every registration in one module whose reads are not all declared. */
  violations({ path }: { path: string }): SlotReadViolation[] {
    const info = this.module(path);
    if (!info) return [];
    const scopes = new Set<string>();
    const found: SlotReadViolation[] = [];
    const visit = (node: ts.Node): void => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        ts.isCallExpression(node.initializer) &&
        ts.isIdentifier(node.initializer.expression) &&
        node.initializer.expression.text === "extensionScope"
      ) {
        scopes.add(node.name.text);
      }
      if (ts.isCallExpression(node) && isRegistration({ call: node, scopes })) {
        const declaration = node.arguments.find((argument) =>
          ts.isObjectLiteralExpression(argument),
        ) as ts.ObjectLiteralExpression | undefined;
        if (declaration) {
          const violation = this.checkRegistration({ module: info, call: node, declaration });
          if (violation) found.push(violation);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(info.sourceFile);
    return found;
  }

  private checkRegistration({
    module,
    call,
    declaration,
  }: {
    module: ModuleInfo;
    call: ts.CallExpression;
    declaration: ts.ObjectLiteralExpression;
  }): SlotReadViolation | undefined {
    const clients = this.moduleClients(module);
    const declared = new Set<string>();
    for (const field of ["reads", "optionalReads"]) {
      const value = objectField({ object: declaration, name: field });
      if (value && ts.isArrayLiteralExpression(value)) {
        for (const key of this.declaredKeys({ module, elements: value.elements, clients })) {
          declared.add(key);
        }
      }
    }
    // A system-tab `source: { api, procedure: "name" }` is declared by the
    // helper itself (it adds the source procedure to `reads`).
    const source = objectField({ object: declaration, name: "source" });
    if (source && ts.isObjectLiteralExpression(source)) {
      const api = objectField({ object: source, name: "api" });
      const procedure = objectField({ object: source, name: "procedure" });
      if (api && ts.isIdentifier(api) && procedure && ts.isStringLiteralLike(procedure)) {
        declared.add(`${this.originalName({ module, name: api.text })}.${procedure.text}`);
      }
      const access = objectField({ object: source, name: "access" });
      if (access) {
        const key = this.procedureKey({ module, expression: access, clients });
        if (key) declared.add(key);
      }
    }
    const used = new Set<string>();
    for (const property of declaration.properties) {
      if (ts.isPropertyAssignment(property)) {
        const name = property.name.getText();
        if (name === "reads" || name === "optionalReads") continue;
      }
      for (const read of this.readsOfNode({ module, node: property })) used.add(read);
    }
    const undeclared = [...used].filter((read) => !declared.has(read)).toSorted();
    if (undeclared.length === 0) return undefined;
    const id =
      objectField({ object: declaration, name: "id" }) ??
      objectField({ object: declaration, name: "extensionId" });
    return {
      file: module.path,
      line: module.sourceFile.getLineAndCharacterOfPosition(call.getStart()).line + 1,
      extension: id && ts.isStringLiteralLike(id) ? id.text : "(extension)",
      undeclared,
    };
  }
}

/** The array literal a top-level `const name = [...]` (optionally `as const` / `satisfies`) is initialized with. */
function arrayInitializer({
  node,
  name,
}: {
  node: ts.Node;
  name: string;
}): ts.ArrayLiteralExpression | undefined {
  if (!ts.isVariableStatement(node)) return undefined;
  for (const declaration of node.declarationList.declarations) {
    if (!ts.isIdentifier(declaration.name) || declaration.name.text !== name) continue;
    let initializer = declaration.initializer;
    while (
      initializer &&
      (ts.isAsExpression(initializer) ||
        ts.isSatisfiesExpression(initializer) ||
        ts.isParenthesizedExpression(initializer))
    ) {
      initializer = initializer.expression;
    }
    if (initializer && ts.isArrayLiteralExpression(initializer)) return initializer;
  }
  return undefined;
}

function objectField({
  object,
  name,
}: {
  object: ts.ObjectLiteralExpression;
  name: string;
}): ts.Expression | undefined {
  for (const property of object.properties) {
    if (ts.isPropertyAssignment(property) && property.name.getText() === name) {
      return property.initializer;
    }
    if (ts.isShorthandPropertyAssignment(property) && property.name.text === name) {
      return property.name;
    }
  }
  return undefined;
}

function isRegistration({
  call,
  scopes,
}: {
  call: ts.CallExpression;
  scopes: ReadonlySet<string>;
}): boolean {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return REGISTRATION_CALLS.has(callee.text);
  return (
    ts.isPropertyAccessExpression(callee) &&
    SCOPE_METHODS.has(callee.name.text) &&
    ts.isIdentifier(callee.expression) &&
    scopes.has(callee.expression.text)
  );
}

/** An identifier used as a value or type reference (not a property name or binding). */
function isReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false;
  if (ts.isVariableDeclaration(parent) && parent.name === node) return false;
  if (ts.isFunctionDeclaration(parent) && parent.name === node) return false;
  if (ts.isParameter(parent) && parent.name === node) return false;
  if (ts.isBindingElement(parent)) return false;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) return false;
  if (ts.isJsxAttribute(parent)) return false;
  if (ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)) return false;
  if (ts.isTypeReferenceNode(parent)) return false;
  return true;
}

/** `import("./x").then((m) => ({ default: m.Y }))` -> `{ specifier, name: "Y" }`. */
function lazyTarget({ call }: { call: ts.CallExpression }): { specifier: string; name: string } | undefined {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "then") return undefined;
  const inner = callee.expression;
  if (
    !ts.isCallExpression(inner) ||
    inner.expression.kind !== ts.SyntaxKind.ImportKeyword ||
    !inner.arguments[0] ||
    !ts.isStringLiteralLike(inner.arguments[0])
  ) {
    return undefined;
  }
  const specifier = inner.arguments[0].text;
  const handler = call.arguments[0];
  if (!handler || !(ts.isArrowFunction(handler) || ts.isFunctionExpression(handler))) {
    return undefined;
  }
  const param = handler.parameters[0];
  if (!param || !ts.isIdentifier(param.name)) return undefined;
  const moduleName = param.name.text;
  let name: string | undefined;
  const visit = (node: ts.Node): void => {
    if (
      !name &&
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === moduleName
    ) {
      name = node.name.text;
    }
    ts.forEachChild(node, visit);
  };
  visit(handler.body);
  return name ? { specifier, name } : { specifier, name: "default" };
}

function collectClientDefinitions({
  node,
  map,
}: {
  node: ts.Node;
  map: Map<string, string>;
}): void {
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.initializer &&
    ts.isCallExpression(node.initializer) &&
    ts.isIdentifier(node.initializer.expression) &&
    node.initializer.expression.text === "createClientDefinition"
  ) {
    const contract = propertyOf({
      object: node.initializer.arguments[0],
      name: "contract",
    });
    if (contract && ts.isIdentifier(contract)) {
      map.set(contract.text, node.name.text);
    }
  }
  ts.forEachChild(node, (child) => collectClientDefinitions({ node: child, map }));
}

/** Contract object name -> client definition name, from `createClientDefinition({ contract: x })` calls. */
export function contractToApiMap({
  sources,
}: {
  sources: readonly { path: string; source: string }[];
}): Map<string, string> {
  const map = new Map<string, string>();
  for (const { path, source } of sources) {
    if (!source.includes("createClientDefinition(")) continue;
    const sourceFile = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
    collectClientDefinitions({ node: sourceFile, map });
  }
  return map;
}
