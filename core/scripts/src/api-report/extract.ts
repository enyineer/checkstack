import { createHash } from "node:crypto";
import ts from "typescript";
import type { ResolvedEntryPoint } from "../export-snapshot/entry-points";
import { libraryOfFile } from "./library-of-file";

/**
 * Declaration-level API report (api-extractor style) of a package's entry
 * points: for every exported name, the normalized TYPE SIGNATURE a consumer
 * compiles against (interface and type alias bodies, function signatures with
 * inferred return types, the type of every const, class members without
 * bodies). The export snapshot records only names and kinds; this records the
 * shape, so a changed slot context, a new required option or a narrowed
 * parameter is visible and can be compared against the base branch.
 */

export interface ApiReportPackage {
  name: string;
  entries: ResolvedEntryPoint[];
}

/** Entry subpath -> export name -> normalized declaration text. */
export type PackageApi = Record<string, Record<string, string>>;

/** The options both API extractions compile the entry points with. */
export const COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
  noEmit: true,
  skipLibCheck: true,
  allowImportingTsExtensions: true,
  resolveJsonModule: true,
  esModuleInterop: true,
  strict: true,
  types: [],
};

const TYPE_FLAGS =
  ts.TypeFormatFlags.NoTruncation |
  ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

/** A value type longer than this is stored as a prefix plus a hash of the whole text. */
const MAX_INLINE_CHARS = 1200;
const KEEP_PREFIX_CHARS = 400;

function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function collapse({ text, root }: { text: string; root: string }): string {
  return text
    // A member keyed by a symbol prints as `__@BRAND@65926`. The number counts
    // the symbols checked so far, so unrelated code would change the report.
    .replaceAll(/__@(\w+)@\d+/g, "[$1]")
    // Only a path prefix: a short root (e.g. "/w" in a container) must not
    // match inside string literals such as "audio/wav".
    .replaceAll(`${root.endsWith("/") ? root.slice(0, -1) : root}/`, "<repo>/")
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .join(" ");
}

function bound({ text }: { text: string }): string {
  if (text.length <= MAX_INLINE_CHARS) return text;
  const hash = createHash("sha1").update(text).digest("hex").slice(0, 12);
  return `${text.slice(0, KEEP_PREFIX_CHARS)} ...[len=${text.length} sha1=${hash}]`;
}

function printDeclaration({
  node,
  printer,
  sourceFile,
}: {
  node: ts.Node;
  printer: ts.Printer;
  sourceFile: ts.SourceFile;
}): string {
  return printer.printNode(ts.EmitHint.Unspecified, node, sourceFile);
}

function signatureTexts({
  type,
  checker,
  at,
}: {
  type: ts.Type;
  checker: ts.TypeChecker;
  at: ts.Node;
}): string[] {
  return type
    .getCallSignatures()
    .map((signature) => checker.signatureToString(signature, at, TYPE_FLAGS));
}

function classText({
  symbol,
  declaration,
  checker,
  root,
}: {
  symbol: ts.Symbol;
  declaration: ts.Node;
  checker: ts.TypeChecker;
  root: string;
}): string {
  const instance = checker.getDeclaredTypeOfSymbol(symbol);
  const constructorType = checker.getTypeOfSymbolAtLocation(symbol, declaration);
  const lines: string[] = [];
  const memberLine = ({
    member,
    prefix,
  }: {
    member: ts.Symbol;
    prefix: string;
  }) => {
    const modifiers = ts.getCombinedModifierFlags(
      member.valueDeclaration ?? member.declarations?.[0] ?? declaration as ts.Declaration,
    );
    if (modifiers & ts.ModifierFlags.Private) return;
    if (modifiers & ts.ModifierFlags.Protected) prefix = `protected ${prefix}`;
    const type = checker.getTypeOfSymbolAtLocation(member, declaration);
    const optional = member.flags & ts.SymbolFlags.Optional ? "?" : "";
    const calls = type.getCallSignatures();
    if (calls.length > 0 && member.flags & ts.SymbolFlags.Method) {
      for (const signature of calls) {
        lines.push(
          `${prefix}${member.name}${optional}${checker.signatureToString(signature, declaration, TYPE_FLAGS)}`,
        );
      }
      return;
    }
    const readonly = modifiers & ts.ModifierFlags.Readonly ? "readonly " : "";
    lines.push(
      `${prefix}${readonly}${member.name}${optional}: ${checker.typeToString(type, declaration, TYPE_FLAGS)}`,
    );
  };
  for (const member of checker.getPropertiesOfType(instance)) {
    memberLine({ member, prefix: "" });
  }
  for (const member of checker.getPropertiesOfType(constructorType)) {
    if (member.name === "prototype") continue;
    memberLine({ member, prefix: "static " });
  }
  for (const signature of constructorType.getConstructSignatures()) {
    lines.push(
      `constructor(${signature
        .getParameters()
        .map(
          (parameter) =>
            `${parameter.name}: ${checker.typeToString(checker.getTypeOfSymbolAtLocation(parameter, declaration), declaration, TYPE_FLAGS)}`,
        )
        .join(", ")})`,
    );
  }
  const typeParameters = (checker.getDeclaredTypeOfSymbol(symbol) as ts.InterfaceType)
    .typeParameters;
  const generics = typeParameters
    ? `<${typeParameters.map((parameter) => checker.typeToString(parameter)).join(", ")}>`
    : "";
  return collapse({
    text: `class ${symbol.name}${generics} { ${lines.toSorted(compareCodeUnits).join("; ")} }`,
    root,
  });
}

/** How the report writes an export that a library declares. */
export const LIBRARY_EXPORT = "re-export:";

/**
 * Libraries that are part of the plugin contract on purpose (see "Libraries in
 * the plugin API" in the docs): a changed shape of theirs is a break of ours.
 */
const CONTRACT_LIBRARY = /^(react|zod|drizzle-orm|@orpc\/.+)$/;

/** The library that declares a symbol outside the plugin contract, if one does. */
function otherLibraryOf({
  declarations,
}: {
  declarations: readonly ts.Declaration[];
}): string | undefined {
  const libraries = declarations.map((declaration) =>
    libraryOfFile({ fileName: declaration.getSourceFile().fileName }),
  );
  const isOther = libraries.every(
    (library) => library !== undefined && !CONTRACT_LIBRARY.test(library),
  );
  return isOther ? libraries[0] : undefined;
}

/** The normalized declaration text of one (alias-resolved) exported symbol. */
function describeSymbol({
  name,
  symbol,
  checker,
  printer,
  root,
}: {
  name: string;
  symbol: ts.Symbol;
  checker: ts.TypeChecker;
  printer: ts.Printer;
  root: string;
}): string {
  const parts: string[] = [];
  const declarations = symbol.declarations ?? [];
  const at = declarations[0];
  if (!at) return "unknown";

  // Another library's export, handed on (test helpers do this): its name and
  // origin are ours to keep, its shape moves with every release of the library.
  const library = otherLibraryOf({ declarations });
  if (library) return `${LIBRARY_EXPORT} ${symbol.name} of ${library}`;

  // Type-space declarations: print the node itself (comments removed).
  for (const declaration of declarations) {
    if (
      ts.isInterfaceDeclaration(declaration) ||
      ts.isTypeAliasDeclaration(declaration) ||
      ts.isEnumDeclaration(declaration)
    ) {
      parts.push(
        collapse({
          text: printDeclaration({
            node: declaration,
            printer,
            sourceFile: declaration.getSourceFile(),
          }).replace(/^export\s/, "").replace(/^declare\s/, ""),
          root,
        }),
      );
    }
  }

  const flags = symbol.flags;
  if (flags & ts.SymbolFlags.Class) {
    parts.push(classText({ symbol, declaration: at, checker, root }));
  } else if (flags & ts.SymbolFlags.Function) {
    const type = checker.getTypeOfSymbolAtLocation(symbol, at);
    for (const text of signatureTexts({ type, checker, at })) {
      parts.push(collapse({ text: `function ${name}${text}`, root }));
    }
  } else if (flags & ts.SymbolFlags.Variable) {
    const type = checker.getTypeOfSymbolAtLocation(symbol, at);
    parts.push(
      bound({
        text: collapse({
          text: `const ${name}: ${checker.typeToString(type, at, TYPE_FLAGS)}`,
          root,
        }),
      }),
    );
  } else if (flags & ts.SymbolFlags.ValueModule && parts.length === 0) {
    const exported = checker
      .getExportsOfModule(symbol)
      .map((member) => member.name)
      .toSorted(compareCodeUnits);
    parts.push(`namespace ${name} { ${exported.join(", ")} }`);
  } else if (parts.length === 0 && flags & ts.SymbolFlags.Value) {
    const type = checker.getTypeOfSymbolAtLocation(symbol, at);
    parts.push(
      bound({
        text: collapse({
          text: `const ${name}: ${checker.typeToString(type, at, TYPE_FLAGS)}`,
          root,
        }),
      }),
    );
  }
  return parts.map((part) => bound({ text: part })).join("\n");
}

/**
 * Builds ONE TypeScript program over every package's entry files and reads each
 * entry's declaration-level surface from the checker (shared program: files a
 * package re-exports from another are parsed and checked once).
 */
export function extractApiReports({
  packages,
  root,
}: {
  packages: ApiReportPackage[];
  root: string;
}): Map<string, PackageApi> {
  // Sorted so the checker visits files in the same order on every OS: type ids,
  // and therefore the printed order of union members, follow check order, and
  // directory listing order differs between macOS and Linux.
  const rootNames = [
    ...new Set(packages.flatMap((pkg) => pkg.entries.map((entry) => entry.file))),
  ].toSorted(compareCodeUnits);
  const program = ts.createProgram({ rootNames, options: COMPILER_OPTIONS });
  const checker = program.getTypeChecker();
  const printer = ts.createPrinter({ removeComments: true });

  const reports = new Map<string, PackageApi>();
  // Describe packages in a fixed order too: printing a type can create new
  // types, so the visiting order also shapes the output.
  const ordered = packages.toSorted((a, b) => compareCodeUnits(a.name, b.name));
  for (const pkg of ordered) {
    const api: PackageApi = {};
    for (const entry of pkg.entries) {
      const sourceFile = program.getSourceFile(entry.file);
      const moduleSymbol = sourceFile
        ? checker.getSymbolAtLocation(sourceFile)
        : undefined;
      const names: Record<string, string> = {};
      if (moduleSymbol) {
        for (const exported of checker.getExportsOfModule(moduleSymbol)) {
          const resolved =
            exported.flags & ts.SymbolFlags.Alias
              ? checker.getAliasedSymbol(exported)
              : exported;
          names[exported.name] = describeSymbol({
            name: exported.name,
            symbol: resolved,
            checker,
            printer,
            root,
          });
        }
      }
      api[entry.subpath] = Object.fromEntries(
        Object.entries(names).toSorted(([a], [b]) => compareCodeUnits(a, b)),
      );
    }
    reports.set(
      pkg.name,
      Object.fromEntries(
        Object.entries(api).toSorted(([a], [b]) => compareCodeUnits(a, b)),
      ),
    );
  }
  return reports;
}
