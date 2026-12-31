/**
 * Typechecks the TypeScript code blocks of the developer guide against the
 * workspace. See `docs-snippets.test.ts` for the rules an author has to know.
 *
 * Each block becomes one in-memory module:
 * - A block that only shows members of an object, a class or an interface is
 *   wrapped, so that it parses (`WRAPS`).
 * - A name the block uses without importing it is imported the way another
 *   block of the page imports it, from a block of the page that exports it, or
 *   from the package that exports it. A name nobody exports is a placeholder of
 *   the example and becomes `any`.
 * - An import from the reader's own module (`./schema`, `@acme/...`) gets what
 *   the other blocks of the page export; the rest is `any`. An import from
 *   `@checkstack/*` or a library has to exist.
 * - A signature or an interface that carries the name of an exported one quotes
 *   it: the real one has to fit (`quotes`).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import ts from "typescript";
import { discoverWorkspacePackages } from "./workspace-packages";

const LANGUAGES = new Set(["ts", "tsx", "typescript"]);

export interface Snippet {
  page: string;
  /** 1-based line of the first line of code. */
  line: number;
  language: "ts" | "tsx";
  code: string;
  /** The author's reason why the block is not checked (`fragment="..."`). */
  fragment?: string;
}

export interface SnippetError {
  page: string;
  line: number;
  message: string;
}

/** The fenced TypeScript blocks of one page, also those inside lists and quotes. */
export function extractSnippets({ page, source }: { page: string; source: string }): Snippet[] {
  const snippets: Snippet[] = [];
  let open: { start: number; prefix: string; fence: string; info: string; body: string[] } | undefined;
  for (const [index, line] of source.split("\n").entries()) {
    if (!open) {
      const fence = /^([\s>]*)(`{3,}|~{3,})/.exec(line);
      if (fence) {
        open = { start: index + 2, prefix: fence[1], fence: fence[2], info: line.slice(fence[0].length).trim(), body: [] };
      }
      continue;
    }
    const text = line.startsWith(open.prefix)
      ? line.slice(open.prefix.length)
      : line.replace(/^[\s>]*/, "");
    if (text.trim() !== open.fence) {
      open.body.push(text);
      continue;
    }
    const language = open.info.split(/\s/, 1)[0];
    if (LANGUAGES.has(language)) {
      const fragment = /\bfragment="([^"]*)"/.exec(open.info);
      snippets.push({
        page,
        line: open.start,
        language: language === "tsx" ? "tsx" : "ts",
        code: open.body.join("\n"),
        ...(fragment && { fragment: fragment[1] }),
      });
    }
    open = undefined;
  }
  return snippets;
}

interface Wrap {
  name: string;
  before: string;
  after: string;
}

/**
 * What a block or a part of one can show. The first that parses wins. `$` is
 * the number of the part, so that two parts do not declare the same name.
 */
const WRAPS: Wrap[] = [
  { name: "module", before: "", after: "" },
  { name: "object", before: "const __object$ = {", after: "};" },
  { name: "function", before: "async function __run$() {", after: "}" },
  { name: "class", before: "abstract class __Class$ { [member: string]: any;", after: "}" },
  { name: "jsx", before: "const __jsx$ = <>", after: "</>;" },
  { name: "attributes", before: "const __attributes$ = <div {...{}} ", after: "/>;" },
  { name: "value", before: "const __value$ = (", after: ");" },
  { name: "array", before: "const __array$ = [", after: "];" },
  { name: "members", before: "type __Members$ = {", after: "};" },
  { name: "type", before: "type __Type$ =", after: ";" },
];

function parses({ code, extension }: { code: string; extension: string }): boolean {
  const file = `snippet.${extension}`;
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.ESNext);
  // Syntax errors of a single file; the public way to them is a whole program.
  return (source as ts.SourceFile & { parseDiagnostics: unknown[] }).parseDiagnostics.length === 0;
}

/** Pseudo code every reader knows: a line `...` and an empty body `{ ... }`. */
const withoutEllipsis = (code: string): string =>
  code
    .split("\n")
    .map((line) => (["...", "...,"].includes(line.trim()) ? line.replace("...", "// ...") : line))
    .join("\n")
    .replaceAll("{ ... }", "{}");

interface Prepared {
  snippet: Snippet;
  /** What the block exports: the other blocks of its page can import it. */
  exports: string[];
  /** A comment with `...` tells the reader that required members are left out. */
  elides: boolean;
  file: string;
  /** The code with its wraps; line 1 holds only the first one. */
  code: string;
  /** Imports and placeholders added in front of the code. */
  prelude: Map<string, string>;
}

/**
 * An excerpt of an interface, or a shape such as `{ id: string }[]`: every
 * member has its type written out and ends like one of a type. As a module the
 * same text would be labels, as an object it would need values.
 */
function typeWrapOf({ text }: { text: string }): Wrap | undefined {
  const isMember = (member: ts.TypeElement): boolean =>
    (ts.isPropertySignature(member) || ts.isMethodSignature(member)) &&
    member.type !== undefined &&
    !ts.isLiteralTypeNode(member.type) &&
    !member.getText().endsWith(",") &&
    isShape(member.type);
  /** Object literals inside the type follow the same rule. */
  const isShape = (node: ts.Node): boolean =>
    ts.isTypeLiteralNode(node)
      ? node.members.length > 0 && node.members.every((member) => isMember(member))
      : ts.forEachChild(node, (child) => (isShape(child) ? undefined : true)) !== true;
  const hasMembers = (node: ts.Node): boolean =>
    ts.isTypeLiteralNode(node) || ts.forEachChild(node, hasMembers) === true;

  return WRAPS.filter(({ name }) => name === "members" || name === "type").find((wrap) => {
    const code = `${wrap.before}\n${text}\n${wrap.after}`.replace("$", "");
    if (!parses({ code, extension: "ts" })) return false;
    const source = ts.createSourceFile("type.ts", code, ts.ScriptTarget.ESNext, true);
    const [statement] = source.statements;
    return (
      source.statements.length === 1 &&
      ts.isTypeAliasDeclaration(statement) &&
      hasMembers(statement.type) &&
      isShape(statement.type)
    );
  });
}

function hasTopLevelReturn({ code }: { code: string }): boolean {
  const visit = (node: ts.Node): boolean =>
    ts.isReturnStatement(node) ||
    (!ts.isFunctionLike(node) && !ts.isClassLike(node) && ts.forEachChild(node, visit) === true);
  return visit(ts.createSourceFile("return.tsx", code, ts.ScriptTarget.ESNext));
}

/** The number of lines its leading `import`s take. */
function importsEnd({ code }: { code: string }): number {
  const source = ts.createSourceFile("imports.tsx", code, ts.ScriptTarget.ESNext);
  const next = source.statements.findIndex((statement) => !ts.isImportDeclaration(statement));
  const last = source.statements.at(next === -1 ? -1 : next - 1);
  return next === 0 || !last ? 0 : source.getLineAndCharacterOfPosition(last.end).line + 1;
}

/**
 * Class members that also parse as something else: `protected async connect() {}`
 * and `capabilities = { ... }` without a declaration.
 */
function showsMembers({ code }: { code: string }): boolean {
  if (/^(?:public|protected|private|readonly|override|abstract) (?!class)/m.test(code)) return true;
  const { statements } = ts.createSourceFile("members.tsx", code, ts.ScriptTarget.ESNext, true);
  const isAssignment = (statement: ts.Statement): boolean =>
    ts.isExpressionStatement(statement) &&
    ts.isBinaryExpression(statement.expression) &&
    statement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isIdentifier(statement.expression.left);
  return statements.length > 0 && statements.every((statement) => isAssignment(statement));
}

/** Whether the text parses inside the wrap. */
function wrapped({ text, wrap, extension }: { text: string; wrap: Wrap; extension: string }): boolean {
  if (hasTopLevelReturn({ code: text }) && !["function", "object", "class"].includes(wrap.name)) {
    return false;
  }
  if (["module", "object", "function"].includes(wrap.name) && showsMembers({ code: text })) return false;
  if (wrap.name === "attributes" && !/^\s*[\w-]+=\{/.test(text)) return false;
  // Any text is valid between two tags.
  if (wrap.name === "jsx" && !/^\s*[<{]/.test(text)) return false;
  return parses({ code: `${wrap.before}\n${text}\n${wrap.after}`.replace("$", ""), extension });
}

/**
 * Splits a block into the longest runs of paragraphs that parse on their own:
 * imports, then the members of an object, then a statement.
 */
function assemble({ code, extension }: { code: string; extension: string }): string | undefined {
  const lines = code.split("\n");
  const blanks = lines.flatMap((line, index) => (line.trim() === "" ? [index] : []));
  let output = "";
  let start = 0;
  let part = 0;
  const add = ({ wrap, end }: { wrap: Wrap; end: number }) => {
    const number = String(part++);
    output += `${wrap.before.replace("$", number)}\n${lines.slice(start, end).join("\n")}\n${wrap.after}`;
    // The blank line between two parts holds the end of one and the start of the next.
    start = end + 1;
  };
  // Imports stand on their own: what follows them can be a member or end in a `return`.
  const imports = importsEnd({ code });
  const afterImports = imports > 0 ? blanks.find((index) => index >= imports) : undefined;
  if (afterImports === imports) add({ wrap: WRAPS[0], end: imports });
  while (start < lines.length) {
    const ends = [lines.length, ...blanks.filter((index) => index > start).toReversed()];
    const longest = (wrapOf: (text: string) => Wrap | undefined) => {
      for (const end of ends) {
        const wrap = wrapOf(lines.slice(start, end).join("\n"));
        if (wrap) return { end, wrap };
      }
    };
    const found =
      longest((text) => typeWrapOf({ text })) ??
      longest((text) => WRAPS.find((wrap) => wrapped({ text, wrap, extension })));
    if (!found) return undefined;
    add(found);
  }
  return output;
}

/** Names a block declares with `export`. */
function exportsOf({ code }: { code: string }): string[] {
  const { statements } = ts.createSourceFile("exports.tsx", code, ts.ScriptTarget.ESNext, true);
  const isExported = (node: ts.Statement): boolean =>
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) ?? false);
  return statements.filter((statement) => isExported(statement)).flatMap((statement) => {
    // A signature without a body quotes the platform's own function.
    if (ts.isFunctionDeclaration(statement) && !statement.body) return [];
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.map(({ name }) => name.getText());
    }
    const { name } = statement as ts.DeclarationStatement;
    return name ? [name.getText()] : [];
  });
}

/**
 * A page that quotes a function or an interface of the platform has to quote it
 * right: the real one must fit the quoted one. Members left out are fine.
 */
function quotes({ code, exporters }: { code: string; exporters: Map<string, string> }): string {
  const { statements } = ts.createSourceFile("quotes.tsx", code, ts.ScriptTarget.ESNext, true);
  return statements
    .flatMap((statement) => {
      const name = (statement as ts.DeclarationStatement).name?.getText();
      const from = name && exporters.get(name);
      if (!from) return [];
      const real = `import("${from}")`;
      if (ts.isFunctionDeclaration(statement) && !statement.body) {
        return [`null! as typeof ${real}.${name} satisfies typeof ${name};`];
      }
      // `z.infer<typeof mySchema>` is the reader's own type, whatever its name.
      const isQuote = ts.isTypeAliasDeclaration(statement) && !statement.type.getText().includes("typeof ");
      if (ts.isInterfaceDeclaration(statement) || isQuote) {
        const count = statement.typeParameters?.length ?? 0;
        const args = count > 0 ? `<${Array.from({ length: count }, () => "any").join(", ")}>` : "";
        return [`null! as ${real}.${name}${args} satisfies ${name}${args};`];
      }
      return [];
    })
    .join("\n");
}

/**
 * The reader's own module (`./schemas`, `@acme/widget-common`) as the page shows
 * it: every name another block exports, from the closest block above.
 */
function pageModule({ block, siblings }: { block: Prepared; siblings: Prepared[] }): string {
  const position = siblings.indexOf(block);
  const nearestFirst = [...siblings.slice(0, position).toReversed(), ...siblings.slice(position + 1)];
  const from = new Map<string, string>();
  for (const { exports, file } of nearestFirst) {
    for (const name of exports) if (!from.has(name)) from.set(name, file);
  }
  return [...from].map(([name, file]) => `export { ${name} } from "${file}";`).join("\n");
}

function prepare({ snippet, file }: { snippet: Snippet; file: string }): Prepared | undefined {
  const source = withoutEllipsis(snippet.code);
  const elides = snippet.code
    .split("\n")
    .some((line) => line.includes("{ ... }") || line.split(/\/[/*]/).slice(1).join("").includes("..."));
  for (const extension of snippet.language === "tsx" ? ["tsx"] : ["ts", "tsx"]) {
    const code = assemble({ code: source, extension });
    if (code !== undefined) {
      return {
        snippet,
        exports: exportsOf({ code }),
        elides,
        file: `${file}.${extension}`,
        code,
        prelude: new Map(),
      };
    }
  }
  return undefined;
}

/** `import` lines of a page by the name they bring in. */
function importsOf(snippets: Snippet[]): Map<string, string> {
  const imports = new Map<string, string>();
  for (const { code } of snippets) {
    for (const [, typeOnly = "", names, from] of code.matchAll(
      /^import (type )?\{([^}]+)\} from "([^"]+)";?/gm,
    )) {
      for (const entry of names.split(",").map((name) => name.trim()).filter(Boolean)) {
        const local = entry.replace(/^type /, "").split(" as ").at(-1)?.trim() ?? entry;
        imports.set(local, `import ${typeOnly}{ ${entry} } from "${from}";`);
      }
    }
    for (const [, local, from] of code.matchAll(/^import (?:type )?\* as (\w+) from "([^"]+)";?/gm)) {
      imports.set(local, `import * as ${local} from "${from}";`);
    }
  }
  return imports;
}

/** Library names the guide uses without an import line. */
const LIBRARIES: Record<string, string[]> = {
  zod: ["z"],
  "drizzle-orm": ["eq", "and", "or", "sql", "inArray", "desc", "lt"],
  "drizzle-orm/pg-core": ["pgTable", "text", "timestamp", "integer", "uuid", "jsonb", "index", "uniqueIndex", "boolean"],
  "@orpc/server": ["ORPCError"],
  react: ["useState", "useMemo", "useEffect", "useCallback", "useRef", "React"],
  "react-router": ["useNavigate", "useParams", "useSearchParams", "Link"],
  "bun:test": ["describe", "it", "test", "expect", "mock", "beforeEach", "afterEach", "beforeAll", "afterAll"],
  "@tanstack/react-query": ["QueryClientProvider", "useQueryClient"],
  "@testing-library/react": ["render", "screen", "waitFor", "fireEvent"],
};

/** Names every page uses for the same thing; typed, so that their use is checked. */
const CONTEXT: Record<string, string> = {
  env: 'import("@checkstack/backend-api").BackendPluginRegistry',
  logger: 'import("@checkstack/common").Logger',
  /** The Drizzle tables of the reader's plugin. */
  schema: 'Record<string, any> & import("zod").ZodType<any>',
};

/** Where a name comes from when several packages export it. */
const PREFERRED = [
  "@checkstack/common",
  "@checkstack/backend-api",
  "@checkstack/frontend-api",
  "@checkstack/ui",
];

/**
 * What a plugin may import: contracts, kits and test helpers. The implementation
 * of another plugin is not among them, and its `schema` or `db` would hide that
 * a block means the reader's own.
 */
function isAuthorPackage({ dir }: { dir: string }): boolean {
  const { checkstack } = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
    checkstack?: { type?: string };
  };
  return checkstack?.type !== "backend";
}

/** The key of a name that is meant as a type, next to a value of the same name. */
const asType = (name: string): string => `type ${name}`;

function exportersByName({ root }: { root: string }): Map<string, string> {
  const all = new Map<string, string[]>();
  for (const file of new Glob("{core,plugins}/*/exports-snapshot.json").scanSync(root)) {
    const snapshot = JSON.parse(readFileSync(path.join(root, file), "utf8")) as {
      package: string;
      entryPoints: Record<string, Record<string, string>>;
    };
    if (!isAuthorPackage({ dir: path.join(root, path.dirname(file)) })) continue;
    for (const [entry, names] of Object.entries(snapshot.entryPoints)) {
      for (const [name, kind] of Object.entries(names)) {
        const module = snapshot.package + entry.slice(1);
        all.set(name, [...(all.get(name) ?? []), module]);
        if (kind === "type" || kind === "interface") all.set(asType(name), [module]);
      }
    }
  }
  const chosen = new Map<string, string>();
  for (const [library, names] of Object.entries(LIBRARIES)) {
    for (const name of names) chosen.set(name, library);
  }
  for (const [name, modules] of all) {
    if (chosen.has(name)) continue;
    chosen.set(name, PREFERRED.find((module) => modules.includes(module)) ?? modules.toSorted()[0]);
  }
  return chosen;
}

/** Entry file of every import path of the workspace. */
async function workspacePaths({ root }: { root: string }): Promise<Record<string, string[]>> {
  const paths: Record<string, string[]> = {};
  for (const { name, absDir } of await discoverWorkspacePackages(root)) {
    const manifest = JSON.parse(readFileSync(path.join(absDir, "package.json"), "utf8")) as {
      main?: string;
      exports?: unknown;
    };
    const entries = manifest.exports ?? (manifest.main ? { ".": manifest.main } : {});
    for (const [key, value] of Object.entries(
      typeof entries === "string" ? { ".": entries } : (entries as Record<string, unknown>),
    )) {
      let target: unknown = value;
      while (target && typeof target === "object") {
        const conditions = target as Record<string, unknown>;
        target = conditions.types ?? conditions.import ?? conditions.default;
      }
      if (typeof target === "string") paths[name + key.slice(1)] = [path.join(absDir, target)];
    }
  }
  return paths;
}

/** Suffix of the file that stands for the reader's own modules on a page. */
const PAGE_MODULE = ".page.ts";

const MISSING_NAME =
  /(?:Cannot find name|No value exists in scope for the shorthand property|Cannot find namespace) '([^']+)'/;
/** A default export or a member of a namespace import of such a file. */
const OF_PAGE_MODULE = /typeof import\("[^"]+\.page"\)|\.page"' has no default export/;
const MISSING_EXPORT = /^(?:Module )?'?"([^"]+)"'? (?:has no exported member|declares '|has no default export)/;
const MISSING_MODULE = /Cannot find module '([^']+)'/;

/**
 * A module this check cannot see: the reader's own (relative, or in an example
 * scope), or one of the Backstage plugin, which lives in its own repository.
 */
const isPlaceholderModule = (specifier: string): boolean =>
  /^(?:\.|@acme\/|@my-org\/|@checkstack\/backstage-plugin)/.test(specifier);

/**
 * Diagnostics that say nothing about an example:
 * - A signature without a body or a value (`function useFoo(): Foo;`), the way
 *   reference pages show one.
 */
const SIGNATURE_ONLY = new Set([1155, 1183, 2391]);
/** The required members an example leaves out; excused where it says so with `// ...`. */
const SAYS_MISSING = /is missing (?:in type|the following properties)|Argument of type '\{\}'|missing implementations|does not implement inherited/;
const VALUE_AS_TYPE = /^'(\w+)' refers to a value, but is being used as a type/;
/** Names an example does not invent: they read as a helper of the platform. */
const KIT_NAME = /^(?:define|with|healthResult)[A-Z]/;
/** Follow-up errors of a placeholder: what it returns is unknown. */
const CAUSED_BY_PLACEHOLDER = new Set([2347, 2571, 2698, 18_046]);
/** Inferred from a placeholder, a type argument is `{}`, `unknown` or `any`. */
const USES_PAGE_MODULE = /from "(?:\.|@acme\/)/;
const EMPTY_INFERENCE =
  /does not exist on type '\{\}'|Type '(?:Versioned<unknown, )?unknown>?'|Client<Record<never, never>, any, any, any>|assignable to type 'never'/;

const WINDOW_NAMES = new Set(["open", "close", "origin", "scope", "name", "event", "status", "self", "top", "parent", "stop", "find", "length"]);

export interface SnippetReport {
  errors: SnippetError[];
  /** Names no package exports, by block; the block uses them as `any`. */
  placeholders: { page: string; line: number; name: string }[];
}

export async function checkSnippets({ root, snippets }: { root: string; snippets: Snippet[] }): Promise<SnippetReport> {
  const errors: SnippetError[] = [];
  const placeholders: SnippetReport["placeholders"] = [];
  const exporters = exportersByName({ root });
  const byPage = Map.groupBy(snippets, (snippet) => snippet.page);
  const pageImports = new Map([...byPage].map(([page, blocks]) => [page, importsOf(blocks)]));

  const directory = path.join(root, "scripts", ".docs-snippets");
  const prepared = new Map<string, Prepared>();
  for (const [index, snippet] of snippets.entries()) {
    if (snippet.fragment !== undefined) continue;
    const block = prepare({ snippet, file: path.join(directory, `block-${index}`) });
    if (block) prepared.set(block.file, block);
    else errors.push({ page: snippet.page, line: snippet.line, message: "does not parse as TypeScript" });
  }

  const modules = path.join(root, "node_modules/.bun/node_modules");
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    moduleDetection: ts.ModuleDetectionKind.Force,
    jsx: ts.JsxEmit.ReactJSX,
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    strict: true,
    // Parameters of a callback given to a placeholder have no type.
    noImplicitAny: false,
    skipLibCheck: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    resolveJsonModule: true,
    types: ["bun"],
    typeRoots: [path.join(modules, "@types")],
    paths: {
      ...(await workspacePaths({ root })),
      // `@types` first: next to it, the JavaScript of the library would win.
      "*": [path.join(modules, "@types/*"), path.join(modules, "*")],
    },
  };
  const textOf = ({ prelude, code }: Prepared): string =>
    // In front of line 1, so that line numbers only shift by that line.
    `${[...prelude.values()].join(" ")} ${code}\nexport {};\n${quotes({ code, exporters })}\n`;

  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists, readFile } = host;
  // A library only some workspaces use is not hoisted: resolve it from its own
  // copy in the package store.
  const store = path.join(root, "node_modules/.bun");
  const storeEntries = readdirSync(store);
  const importerOf = (name: string): string | undefined => {
    const packageName = name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/");
    const entry = storeEntries.find((candidate) =>
      candidate.startsWith(`${packageName.replace("/", "+")}@`),
    );
    return entry && path.join(store, entry, "node_modules", packageName, "index.ts");
  };
  const pages = Map.groupBy(prepared.values(), ({ snippet }) => snippet.page);
  const pageModules = new Map<string, string>();
  for (const block of prepared.values()) {
    const siblings = pages.get(block.snippet.page) ?? [];
    pageModules.set(`${block.file}${PAGE_MODULE}`, pageModule({ block, siblings }));
  }
  host.resolveModuleNameLiterals = (literals, containingFile) =>
    literals.map(({ text }) => {
      const page = `${containingFile}${PAGE_MODULE}`;
      if (isPlaceholderModule(text) && pageModules.has(page)) {
        return { resolvedModule: { resolvedFileName: page, extension: ts.Extension.Ts } };
      }
      if (prepared.has(text)) {
        return { resolvedModule: { resolvedFileName: text, extension: path.extname(text) } };
      }
      const resolved = ts.resolveModuleName(text, containingFile, options, host);
      const importer = resolved.resolvedModule || text.startsWith(".") ? undefined : importerOf(text);
      return importer ? ts.resolveModuleName(text, importer, options, host) : resolved;
    });
  const cache = new Map<string, ts.SourceFile | undefined>();
  const virtual = (file: string): string | undefined => {
    const block = prepared.get(file);
    return block ? textOf(block) : pageModules.get(file);
  };
  host.fileExists = (file) => virtual(file) !== undefined || fileExists(file);
  host.readFile = (file) => virtual(file) ?? readFile(file);
  host.getSourceFile = (file, languageVersion, ...rest) => {
    const text = virtual(file);
    if (text !== undefined) return ts.createSourceFile(file, text, languageVersion, true);
    if (!cache.has(file)) cache.set(file, getSourceFile(file, languageVersion, ...rest));
    return cache.get(file);
  };

  const rootNames = [...prepared.keys(), path.join(root, "core/tsconfig/vite-env.d.ts")];
  /**
   * Names of the browser's `window` that an example means as its own variable
   * (`open={open}`): declared here, so that the global does not type them.
   */
  const shadowGlobals = ({ block, checker, sourceFile }: { block: Prepared; checker: ts.TypeChecker; sourceFile: ts.SourceFile }): boolean => {
    let changed = false;
    const visit = (node: ts.Node): void => {
      // The DOM has a `Text` too; the guide always means the one of the platform.
      if (ts.isTypeReferenceNode(node) && node.getText() === "Text" && !block.prelude.has("Text")) {
        const declarations = checker.getSymbolAtLocation(node.typeName)?.declarations ?? [];
        if (declarations.some((declaration) => declaration.getSourceFile().hasNoDefaultLib)) {
          block.prelude.set("Text", 'import type { Text } from "@checkstack/common";');
          changed = true;
        }
      }
      if (ts.isIdentifier(node) && WINDOW_NAMES.has(node.text) && !block.prelude.has(node.text)) {
        const symbol = ts.isShorthandPropertyAssignment(node.parent)
          ? checker.getShorthandAssignmentValueSymbol(node.parent)
          : checker.getSymbolAtLocation(node);
        const isValue = !ts.isPropertyAccessExpression(node.parent) || node.parent.expression === node;
        if (isValue && symbol?.declarations?.every((d) => d.getSourceFile().hasNoDefaultLib && ts.isVariableDeclaration(d) || d.getSourceFile().hasNoDefaultLib && ts.isFunctionDeclaration(d))) {
          block.prelude.set(node.text, `declare const ${node.text}: any;`);
          changed = true;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return changed;
  };

  let program: ts.Program | undefined;
  for (let pass = 0; pass < 5; pass++) {
    program = ts.createProgram(rootNames, options, host, program);
    let changed = false;
    const found: SnippetError[] = [];
    for (const [file, block] of prepared) {
      const { snippet, prelude } = block;
      const sourceFile = program.getSourceFile(file);
      if (!sourceFile) throw new Error(`No source file for ${file}`);
      if (shadowGlobals({ block, checker: program.getTypeChecker(), sourceFile })) changed = true;
      for (const diagnostic of [
        ...program.getSyntacticDiagnostics(sourceFile),
        ...program.getSemanticDiagnostics(sourceFile),
      ]) {
        const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
        const name = MISSING_NAME.exec(message)?.[1];
        if (name && !prelude.has(name)) {
          const exporter = exporters.get(name);
          const imported =
            pageImports.get(snippet.page)?.get(name) ??
            (pageModules.get(`${file}${PAGE_MODULE}`)?.includes(`export { ${name} }`)
              ? `import { ${name} } from "./page";`
              : undefined);
          const context = CONTEXT[name];
          if (!imported && !exporter && !context) {
            placeholders.push({ page: snippet.page, line: snippet.line, name });
            if (KIT_NAME.test(name)) {
              const message = `No package exports '${name}': a helper that does not exist (any more)?`;
              errors.push({ page: snippet.page, line: snippet.line, message });
            }
          }
          prelude.set(
            name,
            imported ??
              (exporter
                ? `import { ${name} } from "${exporter}";`
                : context
                ? `declare const ${name}: ${context};`
                : `declare const ${name}: any; declare type ${name}<A = any, B = any, C = any> = any;`),
          );
          changed = true;
          continue;
        }
        const value = VALUE_AS_TYPE.exec(message)?.[1];
        const typeExporter = value && exporters.get(asType(value));
        if (typeExporter && prelude.has(value)) {
          prelude.set(value, `import type { ${value} } from "${typeExporter}";`);
          changed = true;
          continue;
        }
        const module = MISSING_MODULE.exec(message)?.[1];
        if (module && isPlaceholderModule(module)) continue;
        // The reader's own module exports more than the page shows.
        if (OF_PAGE_MODULE.test(message)) continue;
        const from = MISSING_EXPORT.exec(message)?.[1];
        if (from && isPlaceholderModule(from)) continue;
        if (SIGNATURE_ONLY.has(diagnostic.code)) continue;
        if (
          (prelude.size > 0 || USES_PAGE_MODULE.test(snippet.code)) &&
          (CAUSED_BY_PLACEHOLDER.has(diagnostic.code) || EMPTY_INFERENCE.test(message))
        ) {
          continue;
        }
        if (block.elides && SAYS_MISSING.test(message)) continue;
        const line = sourceFile.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line;
        // A quote is compared below the block.
        const lines = snippet.code.split("\n").length;
        found.push({
          page: snippet.page,
          line: snippet.line + Math.min(Math.max(line - 1, 0), lines - 1),
          message,
        });
      }
    }
    if (!changed) {
      errors.push(...found);
      break;
    }
  }
  return {
    errors: errors.toSorted((a, b) => a.page.localeCompare(b.page) || a.line - b.line),
    placeholders,
  };
}

export function loadSnippets({ directory }: { directory: string }): Snippet[] {
  return [...new Glob("**/*.{md,mdx}").scanSync(directory)]
    // Written and tested in the repository of the Backstage plugin.
    .filter((page) => !page.startsWith("integrations/backstage-plugin/"))
    .toSorted()
    .flatMap((page) =>
      extractSnippets({ page, source: readFileSync(path.join(directory, page), "utf8") }),
    );
}

export const developerGuide = ({ root }: { root: string }): string =>
  path.join(root, "docs/src/content/docs/developer-guide");

/**
 * Calls of `getExtensionPoint` in a `register(env)` body outside
 * `registerInit`: they compile, but the host refuses them at boot.
 */
export function contributionsInRegister({ snippets }: { snippets: Snippet[] }): SnippetError[] {
  return snippets.flatMap(({ page, line, code }) => {
    const source = ts.createSourceFile("snippet.tsx", code, ts.ScriptTarget.ESNext, true);
    const errors: SnippetError[] = [];
    const visit = (node: ts.Node, inRegister: boolean): void => {
      const called =
        ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
          ? node.expression.name.text
          : undefined;
      if (called === "registerInit") return;
      if (inRegister && called === "getExtensionPoint") {
        errors.push({
          page,
          line: line + source.getLineAndCharacterOfPosition(node.getStart()).line,
          message: "getExtensionPoint throws in register(): call it in init",
        });
      }
      const isRegister =
        ts.isMethodDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "register" &&
        node.parameters[0]?.name.getText() === "env";
      ts.forEachChild(node, (child) => visit(child, inRegister || isRegister));
    };
    visit(source, false);
    return errors;
  });
}
