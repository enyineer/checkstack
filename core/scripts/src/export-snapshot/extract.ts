import ts from "typescript";
import type { ResolvedEntryPoint } from "./entry-points";
import type { ExportKind } from "./schema";

export interface ExtractionPackage {
  name: string;
  hasExportsMap: boolean;
  entries: ResolvedEntryPoint[];
  patterns: string[];
}

export interface ExtractedSnapshot {
  package: string;
  hasExportsMap: boolean;
  entryPoints: Record<string, Record<string, string>>;
  patterns: string[];
}

const COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
  noEmit: true,
  skipLibCheck: true,
  allowImportingTsExtensions: true,
  resolveJsonModule: true,
  esModuleInterop: true,
  // Do not load ambient `@types/*`: only the export surface is read, never
  // checked, and each ambient package is dead weight for a whole-repo program.
  types: [],
};

/** Locale-independent ordering so the committed files are identical everywhere. */
function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** Primary kind of a (resolved) symbol, from its declaration flags. */
function primaryKind({ symbol }: { symbol: ts.Symbol }): { kind: ExportKind; alsoType: boolean } {
  const flags = symbol.flags;
  const hasTypeMeaning =
    (flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias)) !== 0;

  if (flags & ts.SymbolFlags.Class) return { kind: "class", alsoType: false };
  if (flags & ts.SymbolFlags.Enum) return { kind: "enum", alsoType: false };
  if (flags & ts.SymbolFlags.Function) {
    return { kind: "function", alsoType: hasTypeMeaning };
  }
  if (flags & ts.SymbolFlags.Variable) {
    const declaration = symbol.valueDeclaration;
    const isConst =
      declaration !== undefined &&
      ts.isVariableDeclaration(declaration) &&
      (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0;
    return { kind: isConst ? "const" : "variable", alsoType: hasTypeMeaning };
  }
  if (flags & ts.SymbolFlags.ValueModule) {
    return { kind: "namespace", alsoType: hasTypeMeaning };
  }
  if (flags & ts.SymbolFlags.Interface) return { kind: "interface", alsoType: false };
  if (flags & ts.SymbolFlags.TypeAlias) return { kind: "type", alsoType: false };
  if (flags & ts.SymbolFlags.NamespaceModule) {
    // A namespace holding only types is a type-space container.
    return { kind: "type", alsoType: false };
  }
  // `export default <expression>` and other value-only symbols.
  if (flags & ts.SymbolFlags.Value) return { kind: "const", alsoType: false };
  return { kind: "unknown", alsoType: false };
}

/** Kind of an export as seen by an importer, following alias chains. */
function exportKind({
  symbol,
  checker,
}: {
  symbol: ts.Symbol;
  checker: ts.TypeChecker;
}): string {
  let resolved = symbol;
  if (symbol.flags & ts.SymbolFlags.Alias) {
    const aliased = checker.getAliasedSymbol(symbol);
    // `export * as ns from "x"` aliases the module itself.
    resolved = aliased;
    if (aliased.flags & ts.SymbolFlags.Module && !(aliased.flags & ts.SymbolFlags.Variable)) {
      const declaration = symbol.declarations?.[0];
      if (declaration && ts.isNamespaceExport(declaration)) return "namespace";
    }
  }
  const { kind, alsoType } = primaryKind({ symbol: resolved });
  const valueKind = kind !== "interface" && kind !== "type" && kind !== "unknown";
  return alsoType && valueKind ? `${kind}+type` : kind;
}

/**
 * Builds ONE TypeScript program over the entry files of every given package and
 * reads each entry's export surface from the checker. One shared program is
 * what keeps this fast: files a package re-exports from another are parsed once.
 */
export function extractExportSnapshots({
  packages,
}: {
  packages: ExtractionPackage[];
}): Map<string, ExtractedSnapshot> {
  const rootNames = [
    ...new Set(packages.flatMap((pkg) => pkg.entries.map((entry) => entry.file))),
  ];
  const program = ts.createProgram({ rootNames, options: COMPILER_OPTIONS });
  const checker = program.getTypeChecker();

  const snapshots = new Map<string, ExtractedSnapshot>();
  for (const pkg of packages) {
    const entryPoints: Record<string, Record<string, string>> = {};
    for (const entry of pkg.entries) {
      const sourceFile = program.getSourceFile(entry.file);
      const moduleSymbol = sourceFile
        ? checker.getSymbolAtLocation(sourceFile)
        : undefined;
      const names: Record<string, string> = {};
      // A file without imports/exports has no module symbol: it exports nothing.
      if (moduleSymbol) {
        for (const symbol of checker.getExportsOfModule(moduleSymbol)) {
          names[symbol.name] = exportKind({ symbol, checker });
        }
      }
      entryPoints[entry.subpath] = Object.fromEntries(
        Object.entries(names).toSorted(([a], [b]) => compareCodeUnits(a, b)),
      );
    }
    snapshots.set(pkg.name, {
      package: pkg.name,
      hasExportsMap: pkg.hasExportsMap,
      entryPoints: Object.fromEntries(
        Object.entries(entryPoints).toSorted(([a], [b]) => compareCodeUnits(a, b)),
      ),
      patterns: pkg.patterns,
    });
  }
  return snapshots;
}

/** Stable, diff-friendly serialization used for the committed files. */
export function serializeSnapshot({
  snapshot,
}: {
  snapshot: ExtractedSnapshot;
}): string {
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}
