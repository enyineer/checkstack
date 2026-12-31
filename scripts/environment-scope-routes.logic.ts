import ts from "typescript";

/**
 * Which pages read the environment of the global scope, found by walking from
 * each page through the modules it imports and the slot fillers it renders.
 *
 * The top bar shows the environment switch on a route with
 * `scope: { environment: true }`. A page that shows it without reading it has a
 * switch that does nothing; a page that reads it without showing it filters by
 * an environment nobody can see.
 */

/** A module that takes the environment out of the global scope. */
const READS_SCOPE = /\buseGlobalScope(?:Optional)?\s*\(\s*\)/;
const READS_ENVIRONMENT = [
  // `useGlobalScope().environmentId`, `useGlobalScopeOptional()?.environmentId`
  /\buseGlobalScope(?:Optional)?\s*\(\s*\)\s*\??\.\s*environmentId\b/,
  // `const { environmentId } = useGlobalScope()`
  /\{[^{}]*\benvironmentId\b[^{}]*\}\s*=\s*useGlobalScope(?:Optional)?\s*\(/,
];

export function readsEnvironment({ source }: { source: string }): boolean {
  if (!READS_SCOPE.test(source)) return false;
  if (READS_ENVIRONMENT.some((pattern) => pattern.test(source))) return true;
  // `const scope = useGlobalScope()` followed by `scope.environmentId`
  return [
    ...source.matchAll(/\b(\w+)\s*=\s*useGlobalScope(?:Optional)?\s*\(/g),
  ].some(([, name]) =>
    new RegExp(String.raw`\b${name}\s*\??\.\s*environmentId\b`).test(source),
  );
}

export interface ModuleImport {
  specifier: string;
  /** Imported names, or undefined when the whole module is taken. */
  names: string[] | undefined;
}

const parsed = new Map<string, ts.SourceFile>();

/** Many pages lead to the same modules, so each source is parsed once. */
function parse(source: string): ts.SourceFile {
  const known = parsed.get(source);
  if (known) return known;
  const file = ts.createSourceFile("module.tsx", source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  parsed.set(source, file);
  return file;
}

function text(node: ts.Expression | undefined): string {
  return node && ts.isStringLiteralLike(node) ? node.text : "";
}

/** The source without its comments, so a commented-out route does not count. */
function withoutComments(source: string): string {
  const kept: string[] = [];
  const file = parse(source);
  const visit = (node: ts.Node): void => {
    if (node.kind >= ts.SyntaxKind.FirstToken && node.kind <= ts.SyntaxKind.LastToken) {
      const start = node.getStart(file);
      kept.push(start === node.pos ? "" : " ", source.slice(start, node.end));
      return;
    }
    for (const child of node.getChildren(file)) visit(child);
  };
  visit(file);
  return kept.join("");
}

/** Modules a file runs: static and dynamic imports, without type imports. */
export function moduleImports({ source }: { source: string }): ModuleImport[] {
  const file = parse(source);
  const found: ModuleImport[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const specifier = text(node.moduleSpecifier);
      const clause = node.importClause;
      if (clause?.isTypeOnly) return;
      const bindings = clause?.namedBindings;
      const named = bindings && ts.isNamedImports(bindings) ? bindings.elements : undefined;
      if (!named || clause?.name) {
        found.push({ specifier, names: undefined });
        return;
      }
      const names = named
        .filter((element) => !element.isTypeOnly)
        .map((element) => (element.propertyName ?? element.name).text);
      if (names.length > 0) found.push({ specifier, names });
      return;
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      found.push({ specifier: text(node.arguments[0]), names: undefined });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

export interface ReExport {
  specifier: string;
  /** Exported name -> name in the module; undefined for `export *`. */
  names: Map<string, string> | undefined;
}

/** `export { A } from "./a"` and `export * from "./b"` of a barrel. */
export function reExports({ source }: { source: string }): ReExport[] {
  return parse(source).statements.flatMap((node) => {
    if (!ts.isExportDeclaration(node) || node.isTypeOnly || !node.moduleSpecifier) return [];
    const clause = node.exportClause;
    return [
      {
        specifier: text(node.moduleSpecifier),
        names:
          clause && ts.isNamedExports(clause)
            ? new Map(
                clause.elements
                  .filter((element) => !element.isTypeOnly)
                  .map((element) => [
                    element.name.text,
                    (element.propertyName ?? element.name).text,
                  ]),
              )
            : undefined,
      },
    ];
  });
}

/** Slots a module renders or reads the fillers of. */
export function renderedSlots({ source }: { source: string }): string[] {
  if (!source.includes("Slot")) return [];
  const code = withoutComments(source);
  return [
    ...code.matchAll(
      /(?:\bslot=\{|\buseSlotExtensions\(\s*|\bgetExtensions\(\s*)(\w+Slot)\b/g,
    ),
  ].map(([, slot]) => slot!);
}

/** The text between the bracket at `open` and the one that closes it. */
export function bracketed({ source, open }: { source: string; open: number }): string {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  const start = source[open]!;
  const end = pairs[start];
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index]!;
    if (char === '"' || char === "'" || char === "`") {
      index = source.indexOf(char, index + 1);
      if (index === -1) break;
      continue;
    }
    if (char === start) depth += 1;
    if (char === end) {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  return source.slice(open + 1);
}

/** What a filler or route entry mounts: a module it loads, or a component. */
export interface Mounted {
  specifiers: string[];
  components: string[];
}

function mounted({ entry, source }: { entry: string; source: string }): Mounted {
  const loads = [...entry.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)].map(
    ([, specifier]) => specifier!,
  );
  // `load: loadSystemHub`, a loader shared by several entries of the file.
  for (const [, loader] of entry.matchAll(/\bload:\s*(\w+)\s*,/g)) {
    const at = source.search(new RegExp(String.raw`\bconst ${loader}\b`));
    const shared = /\bimport\(\s*["']([^"']+)["']\s*\)/.exec(source.slice(Math.max(at, 0)));
    if (at !== -1 && shared) loads.push(shared[1]!);
  }
  const components = [
    ...entry.matchAll(/\b(?:component|element):\s*<?(\w+)/g),
  ].map(([, name]) => name!);
  return { specifiers: loads, components };
}

export interface SlotFiller extends Mounted {
  slot: string;
}

/** `ext.slot(XSlot, { ... })` entries of a plugin module. */
export function slotFillers({ source }: { source: string }): SlotFiller[] {
  if (!source.includes(".slot(")) return [];
  const code = withoutComments(source);
  return [...code.matchAll(/\.slot\(\s*(\w+Slot)\b/g)].map((match) => ({
    slot: match[1]!,
    ...mounted({
      entry: bracketed({ source: code, open: match.index + ".slot".length }),
      source: code,
    }),
  }));
}

export interface PageRoute extends Mounted {
  /** The route reference: "catalogRoutes.routes.home". */
  route: string;
  /** Declares `scope: { environment: true }`. */
  declares: boolean;
  /** Renders without the app shell, so it has no top bar. */
  chromeless: boolean;
}

/** Route and settings page entries (`{ route: xRoutes.routes.y, load, gate, scope }`) of a plugin module. */
export function pageRoutes({ source }: { source: string }): PageRoute[] {
  if (!source.includes("route:") && !source.includes("descriptor:")) return [];
  const code = withoutComments(source);
  return [...code.matchAll(/\{\s*(?:route|descriptor):\s*(\w+(?:\.\w+)*)\s*,/g)].map((match) => {
    const entry = bracketed({ source: code, open: match.index });
    return {
      route: match[1]!,
      declares: /\bscope:\s*\{[^}]*\benvironment:\s*true\b/.test(entry),
      chromeless: /\bchrome:\s*"none"/.test(entry),
      ...mounted({ entry, source: code }),
    };
  });
}

export interface ModuleGraph {
  /** Source of a file, by absolute path. */
  sources: ReadonlyMap<string, string>;
  /** The file a specifier means in `from`, or undefined outside the graph. */
  resolve: (params: { specifier: string; from: string }) => string | undefined;
}

/** Where a barrel takes `name` from, followed to the file that defines it. */
function definingFiles({
  graph,
  file,
  name,
  seen = new Set<string>(),
}: {
  graph: ModuleGraph;
  file: string;
  name: string;
  seen?: Set<string>;
}): string[] {
  if (seen.has(file)) return [];
  seen.add(file);
  const source = graph.sources.get(file) ?? "";
  if (
    new RegExp(
      String.raw`\bexport\s+(?:default\s+)?(?:async\s+)?(?:const|let|function|class)\s+${name}\b`,
    ).test(source)
  ) {
    return [file];
  }
  const found: string[] = [];
  for (const { specifier, names } of reExports({ source })) {
    const inner = names === undefined ? name : names.get(name);
    const target = inner && graph.resolve({ specifier, from: file });
    if (inner && target) {
      found.push(...definingFiles({ graph, file: target, name: inner, seen }));
    }
  }
  // `import { A } from "./a"; export { A };`
  if (found.length === 0) {
    for (const imported of moduleImports({ source })) {
      if (!imported.names?.includes(name)) continue;
      const target = graph.resolve({ specifier: imported.specifier, from: file });
      if (target) found.push(...definingFiles({ graph, file: target, name, seen }));
    }
  }
  return found;
}

/** Files an entry or a module leads to. */
function importedFiles({
  graph,
  file,
  imports,
}: {
  graph: ModuleGraph;
  file: string;
  imports: ModuleImport[];
}): string[] {
  return imports.flatMap(({ specifier, names }) => {
    const target = graph.resolve({ specifier, from: file });
    if (target === undefined) return [];
    if (names === undefined) return [target];
    return names.flatMap((name) => {
      const files = definingFiles({ graph, file: target, name });
      // A name the walk cannot follow (`export default connect(...)`): take the module.
      return files.length > 0 ? files : [target];
    });
  });
}

/** The files a route, settings page or slot filler of `file` mounts. */
export function mountedFiles({
  graph,
  file,
  entry,
}: {
  graph: ModuleGraph;
  file: string;
  entry: Mounted;
}): string[] {
  const source = graph.sources.get(file) ?? "";
  const imports = moduleImports({ source });
  return importedFiles({
    graph,
    file,
    imports: [
      ...entry.specifiers.map((specifier) => ({ specifier, names: undefined })),
      ...entry.components.flatMap((component) =>
        imports
          .filter(({ names }) => names?.includes(component))
          .map(({ specifier }) => ({ specifier, names: [component] })),
      ),
    ],
  });
}

/**
 * The chain of files from `start` to the first one that reads the environment,
 * or undefined when none does.
 */
export function pathToEnvironmentRead({
  graph,
  start,
  fillers,
}: {
  graph: ModuleGraph;
  start: string[];
  /** Slot -> files its fillers mount. */
  fillers: ReadonlyMap<string, string[]>;
}): string[] | undefined {
  const queue = start.map((file) => [file]);
  const seen = new Set(start);
  for (let chain = queue.shift(); chain; chain = queue.shift()) {
    const file = chain.at(-1)!;
    const source = graph.sources.get(file) ?? "";
    if (readsEnvironment({ source })) return chain;
    const next = [
      ...importedFiles({ graph, file, imports: moduleImports({ source }) }),
      ...renderedSlots({ source }).flatMap((slot) => fillers.get(slot) ?? []),
    ];
    for (const target of next) {
      if (seen.has(target)) continue;
      seen.add(target);
      queue.push([...chain, target]);
    }
  }
  return undefined;
}
