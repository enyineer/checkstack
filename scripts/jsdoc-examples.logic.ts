import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * Extracts the code examples of JSDoc comments and typechecks them.
 *
 * Editors show an `@example` in the hover of a name, so plugin authors copy it.
 * Nothing compiled those blocks, and they drifted with every rename. Each block
 * becomes a virtual module in the package it documents, and all of them are
 * checked in ONE program.
 *
 * An example is a fragment, so names it does not declare are imported for it,
 * from the first of:
 *
 * 1. the example context (`scripts/fixtures/jsdoc-example-context.tsx.txt`): the
 *    typed stand-ins for what surrounds the code in a plugin (`env`,
 *    `pluginMetadata`, `stationId`, ...)
 * 2. the package that is documented, by its PUBLIC entry points
 * 3. the other plugin-facing packages
 * 4. a few libraries every plugin uses (React, `z` of zod, drizzle, bun:test)
 *
 * A name none of them has is an error, which is the point: a renamed or
 * withdrawn export fails here.
 */

export interface ExampleBlock {
  /** Absolute path of the documented file. */
  file: string;
  /** 1-based line of the block's first code line in that file. */
  line: number;
  code: string;
  extension: "ts" | "tsx";
}

const CODE_LANGUAGES: Record<string, ExampleBlock["extension"]> = {
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
};

/** The text of a comment without its `/**`, ` * ` and closing frame, line by line. */
function commentLines({ comment }: { comment: string }): string[] {
  return comment.split("\n").map((line, index, all) => {
    let text = line;
    if (index === 0) text = text.replace(/^\s*\/\*\*/, "");
    if (index === all.length - 1) text = text.replace(/\*\/\s*$/, "");
    return index === 0 ? text : text.replace(/^\s*\* ?/, "");
  });
}

/** Un-escapes what cannot be written literally inside a block comment. */
const unescapeComment = (text: string): string => text.replaceAll(String.raw`*\/`, "*/");

/** The code blocks of one JSDoc comment. */
export function extractCommentExamples({
  comment,
}: {
  comment: string;
}): { line: number; code: string; extension: ExampleBlock["extension"] }[] {
  const lines = commentLines({ comment });
  const blocks: { line: number; code: string; extension: ExampleBlock["extension"] }[] = [];
  let fence: { language: string; start: number; lines: string[] } | undefined;
  let example: { start: number; lines: string[]; fenced: boolean } | undefined;

  const closeExample = (): void => {
    if (example && !example.fenced && example.lines.join("").trim() !== "") {
      blocks.push({
        line: example.start,
        code: unescapeComment(example.lines.join("\n")),
        extension: "tsx",
      });
    }
    example = undefined;
  };

  for (const [index, line] of lines.entries()) {
    const fenceMark = /^\s*```(\w*)/.exec(line);
    if (fence) {
      if (fenceMark) {
        const extension = CODE_LANGUAGES[fence.language];
        if (extension) {
          blocks.push({
            line: fence.start,
            code: unescapeComment(fence.lines.join("\n")),
            extension,
          });
        }
        fence = undefined;
      } else fence.lines.push(line);
      continue;
    }
    if (fenceMark) {
      fence = { language: fenceMark[1] ?? "", start: index + 1, lines: [] };
      if (example) example.fenced = true;
      continue;
    }
    const tag = /^\s*@(\w+)(|\W.*)$/.exec(line);
    if (tag) {
      closeExample();
      // The words after `@example` are a caption.
      if (tag[1] === "example") example = { start: index + 1, lines: [], fenced: false };
      continue;
    }
    example?.lines.push(line);
  }
  closeExample();
  return blocks;
}

/** Every example of a source file, found through the parser (not in strings). */
export function extractFileExamples({
  file,
  source = readFileSync(file, "utf8"),
}: {
  file: string;
  source?: string;
}): ExampleBlock[] {
  if (!source.includes("```") && !source.includes("@example")) return [];
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.ESNext, true);
  const seen = new Set<number>();
  const blocks: ExampleBlock[] = [];
  const visit = (node: ts.Node): void => {
    for (const range of ts.getLeadingCommentRanges(source, node.getFullStart()) ?? []) {
      if (seen.has(range.pos)) continue;
      seen.add(range.pos);
      const comment = source.slice(range.pos, range.end);
      if (!comment.startsWith("/**")) continue;
      const start = sourceFile.getLineAndCharacterOfPosition(range.pos).line + 1;
      for (const block of extractCommentExamples({ comment })) {
        blocks.push({ file, ...block, line: start + block.line });
      }
    }
    for (const child of node.getChildren(sourceFile)) visit(child);
  };
  visit(sourceFile);
  return blocks;
}

/** Names a block declares or imports itself, and names it refers to. */
function namesOf({ code, extension }: { code: string; extension: string }): {
  declared: Set<string>;
  used: Set<string>;
} {
  const sourceFile = ts.createSourceFile(
    `example.${extension}`,
    code,
    ts.ScriptTarget.ESNext,
    true,
  );
  const declared = new Set<string>();
  const used = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      const { parent } = node;
      const isMember =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isQualifiedName(parent) && parent.right === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isMethodDeclaration(parent) && parent.name === node) ||
        (ts.isPropertySignature(parent) && parent.name === node) ||
        (ts.isMethodSignature(parent) && parent.name === node) ||
        (ts.isPropertyDeclaration(parent) && parent.name === node) ||
        (ts.isBindingElement(parent) && parent.propertyName === node) ||
        ts.isJsxAttribute(parent) ||
        ts.isLabeledStatement(parent);
      const isDeclaration =
        !isMember &&
        "name" in parent &&
        parent.name === node &&
        !ts.isShorthandPropertyAssignment(parent) &&
        !ts.isExportSpecifier(parent);
      if (isDeclaration) declared.add(node.text);
      else if (!isMember) used.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { declared, used };
}

/** Name -> the module specifier an example gets it from. */
export type ExampleImports = ReadonlyMap<string, string>;

/** The import lines for the names a block uses without declaring them. */
export function importsFor({
  code,
  extension,
  sources,
}: {
  code: string;
  extension: string;
  /** In order of precedence. */
  sources: readonly ExampleImports[];
}): string {
  const { declared, used } = namesOf({ code, extension });
  const bySpecifier = new Map<string, string[]>();
  for (const name of used) {
    if (declared.has(name)) continue;
    const specifier = sources.map((source) => source.get(name)).find(Boolean);
    if (!specifier) continue;
    bySpecifier.set(specifier, [...(bySpecifier.get(specifier) ?? []), name]);
  }
  // One line, so a diagnostic's line number is the block's line number.
  return [...bySpecifier]
    .map(([specifier, names]) => `import { ${names.join(", ")} } from "${specifier}";`)
    .join(" ");
}

export interface ExamplePackage {
  name: string;
  /** Absolute path of the package. */
  dir: string;
  /** Import specifier -> absolute entry file. */
  entries: ReadonlyMap<string, string>;
}

export interface ExampleProblem {
  file: string;
  line: number;
  message: string;
}

/**
 * What is wrong only because an example is a fragment: a `return` without its
 * function, and an import of the author's own file (`./MyPage`).
 */
function isFragmentOnly({
  diagnostic,
  sourceFile,
}: {
  diagnostic: ts.Diagnostic;
  sourceFile: ts.SourceFile;
}): boolean {
  const RETURN_OUTSIDE_FUNCTION = 1108;
  const MODULE_NOT_FOUND = 2307;
  if (diagnostic.code === RETURN_OUTSIDE_FUNCTION) return true;
  return (
    diagnostic.code === MODULE_NOT_FOUND &&
    /^["']\.\.?\//.test(sourceFile.text.slice(diagnostic.start ?? 0))
  );
}

/** Every example of the given files, compiled in one program. */
export function checkExamples({
  root,
  packages,
  files,
  contextFile: contextTextFile,
  libraries,
}: {
  root: string;
  packages: readonly ExamplePackage[];
  files: readonly string[];
  /** A `.tsx.txt` file: only this program resolves its imports, so no other typecheck or linter may take it. */
  contextFile: string;
  /** Library specifier -> a package directory it is installed for. */
  libraries: Readonly<Record<string, string>>;
}): { problems: ExampleProblem[]; blocks: number } {
  const blocks = files.flatMap((file) => extractFileExamples({ file }));
  const paths: Record<string, string[]> = {};
  for (const pkg of packages) {
    for (const [specifier, entry] of pkg.entries) paths[specifier] = [entry];
  }
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    moduleDetection: ts.ModuleDetectionKind.Force,
    jsx: ts.JsxEmit.ReactJSX,
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    resolveJsonModule: true,
    esModuleInterop: true,
    types: ["bun"],
    typeRoots: [path.join(root, "node_modules/@types")],
    paths,
  };

  // An example may use a library its package does not install (a component in the
  // example of a contract), so every library resolves from one package.
  // `bun:test` is ambient (`@types/bun`) and has no file.
  for (const [name, packageDir] of Object.entries(libraries)) {
    if (name.startsWith("bun:")) continue;
    const resolved = ts.resolveModuleName(
      name,
      path.join(packageDir, "index.ts"),
      // Without `paths`: the compiler caches the patterns per `paths` object.
      { ...options, paths: undefined },
      ts.sys,
      undefined,
      undefined,
      ts.ModuleKind.ESNext,
    ).resolvedModule;
    if (!resolved) throw new Error(`${name} is not installed for ${packageDir}`);
    paths[name] = [resolved.resolvedFileName];
  }

  // The libraries' own exports, for the auto-imports.
  const probe = path.join(root, "scripts/__jsdoc-example-libraries.ts");
  const contextFile = contextTextFile.replace(/\.txt$/, "");
  const virtual = new Map<string, string>([
    [contextFile, readFileSync(contextTextFile, "utf8")],
    [
      probe,
      Object.keys(libraries).map((name, index) => `import * as m${index} from "${name}";`).join("\n"),
    ],
  ]);
  const baseHost = ts.createCompilerHost(options, true);
  const host: ts.CompilerHost = {
    ...baseHost,
    fileExists: (file) => virtual.has(file) || baseHost.fileExists(file),
    readFile: (file) => virtual.get(file) ?? baseHost.readFile(file),
    getSourceFile: (file, languageVersion, ...rest) => {
      const text = virtual.get(file);
      return text === undefined
        ? baseHost.getSourceFile(file, languageVersion, ...rest)
        : ts.createSourceFile(file, text, languageVersion, true);
    },
  };
  const entryFiles = packages.flatMap((pkg) => [...pkg.entries.values()]);
  const surface = ts.createProgram({
    rootNames: [...entryFiles, contextFile, probe],
    options,
    host,
  });
  const checker = surface.getTypeChecker();
  const exportsOf = (file: string): string[] => {
    const sourceFile = surface.getSourceFile(file);
    const symbol = sourceFile && checker.getSymbolAtLocation(sourceFile);
    // A script entry (the Tailwind preset) has no typed exports to import.
    if (!symbol && /\.[cm]?jsx?$/.test(file)) return [];
    if (!symbol) throw new Error(`Cannot read the exports of ${file}`);
    return checker.getExportsOfModule(symbol).map((entry) => entry.name);
  };
  const importsOf = (entries: Iterable<[string, string]>): Map<string, string> => {
    const map = new Map<string, string>();
    for (const [specifier, file] of entries) {
      for (const name of exportsOf(file)) if (!map.has(name)) map.set(name, specifier);
    }
    return map;
  };
  const context = importsOf([[contextFile, contextFile]]);
  // A host-only name is never handed to an example: it would teach an import a
  // plugin may not write.
  const own = new Map(
    packages.map(
      (pkg) =>
        [
          pkg.dir,
          importsOf([...pkg.entries].filter(([specifier]) => !specifier.endsWith("/host"))),
        ] as const,
    ),
  );
  const shared = new Map<string, string>();
  for (const map of own.values()) {
    for (const [name, specifier] of map) if (!shared.has(name)) shared.set(name, specifier);
  }
  const library = new Map<string, string>();
  for (const statement of surface.getSourceFile(probe)?.statements ?? []) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const symbol = checker.getSymbolAtLocation(statement.moduleSpecifier);
    if (!symbol) throw new Error(`Cannot resolve ${statement.moduleSpecifier.text}`);
    for (const entry of checker.getExportsOfModule(symbol)) {
      // zod also exports each builder by its bare name, `undefined` included.
      if (statement.moduleSpecifier.text === "zod" && entry.name !== "z") continue;
      if (!library.has(entry.name)) library.set(entry.name, statement.moduleSpecifier.text);
    }
  }

  const modules = new Map<string, ExampleBlock>();
  for (const [index, block] of blocks.entries()) {
    const pkg = packages.find((entry) => block.file.startsWith(entry.dir + path.sep));
    if (!pkg) throw new Error(`${block.file} belongs to none of the given packages`);
    // In a directory of its own, so `./plugin-metadata` in an example is the
    // author's file and never the neighbor of the documented one.
    const file = path.join(
      path.dirname(block.file),
      "__jsdoc-examples__",
      `example-${index}.${block.extension}`,
    );
    const imports = importsFor({
      code: block.code,
      extension: block.extension,
      sources: [context, own.get(pkg.dir) ?? new Map(), shared, library],
    });
    virtual.set(file, `${imports}\n${block.code}`);
    modules.set(file, block);
  }
  const program = ts.createProgram({
    rootNames: [...modules.keys()],
    options,
    host,
    oldProgram: surface,
  });

  const problems: ExampleProblem[] = [];
  // A mistake here would silently turn the names it declares into `any`.
  const contextSource = program.getSourceFile(contextFile);
  for (const diagnostic of contextSource ? program.getSemanticDiagnostics(contextSource) : []) {
    problems.push({
      file: path.relative(root, contextTextFile),
      line: (contextSource?.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line ?? 0) + 1,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    });
  }
  for (const [file, block] of modules) {
    const sourceFile = program.getSourceFile(file);
    if (!sourceFile) throw new Error(`The example ${file} was not compiled`);
    for (const diagnostic of [
      ...program.getSyntacticDiagnostics(sourceFile),
      ...program.getSemanticDiagnostics(sourceFile),
    ]) {
      if (isFragmentOnly({ diagnostic, sourceFile })) continue;
      const at = sourceFile.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
      problems.push({
        file: path.relative(root, block.file),
        line: block.line + Math.max(0, at.line - 1),
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      });
    }
  }
  return { problems, blocks: blocks.length };
}

/** Source files of a package whose comments a plugin author can meet. */
export function documentedFiles({ packageDir }: { packageDir: string }): string[] {
  const src = path.join(packageDir, "src");
  if (!existsSync(src)) return [];
  return [...new Bun.Glob("**/*.{ts,tsx}").scanSync({ cwd: src })]
    .filter((file) => !/\.(test|stories)\.tsx?$/.test(file) && !file.startsWith("generated/"))
    .map((file) => path.join(src, file))
    .toSorted();
}
