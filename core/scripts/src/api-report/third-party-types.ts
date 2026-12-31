import path from "node:path";
import ts from "typescript";
import { COMPILER_OPTIONS, type ApiReportPackage } from "./extract";

/**
 * Finds the types of OTHER libraries that are part of the plugin contract.
 *
 * Starting at every exported name of the plugin-facing packages, it follows the
 * declarations a consumer compiles against (annotations, inferred return and
 * const types, class members, and every repo type they mention, exported or
 * not) and records each type that a library in `node_modules` declares. A major
 * of such a library is a break of the Checkstack plugin API.
 */
export interface ThirdPartyTypeUse {
  /** The library that declares the type (`@types/pg` counts as `pg`). */
  library: string;
  /** The type's name in that library. */
  typeName: string;
  /** Repo-relative file of the declaration that names it. */
  file: string;
  line: number;
  /** The declaration that names it. */
  declaration: string;
  /** The plugin-facing export through which it is reached. */
  exportedBy: string;
}

/** The npm package a declaration file belongs to, or undefined for repo files. */
export function libraryOfFile({ fileName }: { fileName: string }): string | undefined {
  const marker = "/node_modules/";
  const index = fileName.lastIndexOf(marker);
  if (index === -1) return undefined;
  const [first, second] = fileName.slice(index + marker.length).split("/");
  if (!first?.startsWith("@")) return first;
  if (first === "@types" && second) {
    const [scope, name] = second.split("__");
    return name ? `@${scope}/${name}` : scope;
  }
  return `${first}/${second}`;
}

const TYPE_NODE_FLAGS =
  ts.NodeBuilderFlags.NoTruncation |
  ts.NodeBuilderFlags.UseAliasDefinedOutsideCurrentScope |
  ts.NodeBuilderFlags.IgnoreErrors;

/** Nodes the checker builds for an inferred type carry the symbol they name. */
type SynthesizedNode = ts.Node & { symbol?: ts.Symbol };

function isHidden({ node }: { node: ts.Declaration }): boolean {
  if (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Private) return true;
  const name = ts.getNameOfDeclaration(node);
  return name !== undefined && ts.isPrivateIdentifier(name);
}

class ContractWalker {
  readonly uses = new Map<string, ThirdPartyTypeUse>();
  private readonly seen = new Set<ts.Node>();
  private readonly queue: { declaration: ts.Declaration; exportedBy: string }[] = [];

  constructor(
    private readonly program: ts.Program,
    private readonly checker: ts.TypeChecker,
    private readonly root: string,
  ) {}

  addExport({ symbol, exportedBy }: { symbol: ts.Symbol; exportedBy: string }): void {
    this.reach({ symbol, exportedBy });
  }

  walk(): void {
    for (let next = this.queue.shift(); next; next = this.queue.shift()) {
      this.visitDeclaration(next);
    }
  }

  private resolve(symbol: ts.Symbol): ts.Symbol {
    return symbol.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(symbol) : symbol;
  }

  /** Queue a repo declaration, or record a library's type used at `from`. */
  private reach({
    symbol,
    exportedBy,
    from,
  }: {
    symbol: ts.Symbol;
    exportedBy: string;
    from?: ts.Declaration;
  }): void {
    const target = this.resolve(symbol);
    if (target.flags & ts.SymbolFlags.TypeParameter) return;
    for (const declaration of target.declarations ?? []) {
      const file = declaration.getSourceFile();
      if (this.program.isSourceFileDefaultLibrary(file)) return;
      const library = libraryOfFile({ fileName: file.fileName });
      if (library === undefined) {
        if (this.seen.has(declaration)) continue;
        this.seen.add(declaration);
        this.queue.push({ declaration, exportedBy });
        continue;
      }
      // `import * as Library`: the checker names the module by its file path.
      const typeName = target.flags & ts.SymbolFlags.ValueModule ? "*" : target.name;
      this.record({ library, typeName, exportedBy, from: from ?? declaration });
      return;
    }
  }

  private record({
    library,
    typeName,
    exportedBy,
    from,
  }: {
    library: string;
    typeName: string;
    exportedBy: string;
    from: ts.Declaration;
  }): void {
    const source = from.getSourceFile();
    const name = ts.getNameOfDeclaration(from);
    const declaration =
      name && ts.isIdentifier(name) ? name.text : ts.SyntaxKind[from.kind];
    const file = path.relative(this.root, source.fileName);
    const key = `${library} ${typeName} ${file} ${declaration}`;
    if (this.uses.has(key)) return;
    this.uses.set(key, {
      library,
      typeName,
      file,
      line: source.getLineAndCharacterOfPosition(from.getStart(source)).line + 1,
      declaration,
      exportedBy,
    });
  }

  private visitDeclaration({
    declaration,
    exportedBy,
  }: {
    declaration: ts.Declaration;
    exportedBy: string;
  }): void {
    const at = { from: declaration, exportedBy };
    if (ts.isSourceFile(declaration)) {
      const module = this.checker.getSymbolAtLocation(declaration);
      for (const symbol of module ? this.checker.getExportsOfModule(module) : []) {
        this.reach({ symbol, exportedBy, from: declaration });
      }
      return;
    }
    if (ts.isClassDeclaration(declaration) || ts.isClassExpression(declaration)) {
      for (const clause of declaration.heritageClauses ?? []) this.visitNode({ node: clause, ...at });
      for (const parameter of declaration.typeParameters ?? []) this.visitNode({ node: parameter, ...at });
      for (const member of declaration.members) {
        if (!isHidden({ node: member })) this.visitSignature({ node: member, ...at });
      }
      return;
    }
    if (ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration)) {
      ts.forEachChild(declaration, (node) => this.visitNode({ node, ...at }));
      return;
    }
    this.visitSignature({ node: declaration, ...at });
  }

  /** The types of a value declaration: written where written, else inferred. */
  private visitSignature({
    node,
    from,
    exportedBy,
  }: {
    node: ts.Declaration;
    from: ts.Declaration;
    exportedBy: string;
  }): void {
    const at = { from, exportedBy };
    if (ts.isFunctionLike(node) && !ts.isPropertySignature(node)) {
      for (const parameter of node.typeParameters ?? []) this.visitNode({ node: parameter, ...at });
      for (const parameter of node.parameters) this.visitSignature({ node: parameter, ...at });
      if (node.type) {
        this.visitNode({ node: node.type, ...at });
      } else if (!ts.isConstructorDeclaration(node)) {
        const signature = this.checker.getSignatureFromDeclaration(node);
        if (signature) this.visitType({ type: signature.getReturnType(), ...at });
      }
      return;
    }
    const written = (node as { type?: ts.Node }).type;
    if (written && ts.isTypeNode(written)) {
      this.visitNode({ node: written, ...at });
      return;
    }
    if (
      ts.isVariableDeclaration(node) ||
      ts.isPropertyDeclaration(node) ||
      ts.isParameter(node) ||
      ts.isBindingElement(node)
    ) {
      this.visitType({ type: this.checker.getTypeAtLocation(node), ...at });
    }
  }

  private visitType({
    type,
    from,
    exportedBy,
  }: {
    type: ts.Type;
    from: ts.Declaration;
    exportedBy: string;
  }): void {
    const node = this.checker.typeToTypeNode(type, from, TYPE_NODE_FLAGS);
    if (node) this.visitNode({ node, from, exportedBy });
  }

  /** Reach every symbol a type node names, in source or built by the checker. */
  private visitNode({
    node,
    from,
    exportedBy,
  }: {
    node: ts.Node;
    from: ts.Declaration;
    exportedBy: string;
  }): void {
    if (ts.isIdentifier(node)) {
      const parent = node.parent as ts.Node | undefined;
      // `property.name` / parameter names name themselves, not a type.
      if (parent && (parent as { name?: ts.Node }).name === node && !ts.isPropertyAccessExpression(parent)) return;
      const symbol =
        (node as SynthesizedNode).symbol ??
        (node.pos >= 0 ? this.checker.getSymbolAtLocation(node) : undefined);
      if (symbol) this.reach({ symbol, from, exportedBy });
      return;
    }
    if (ts.isImportTypeNode(node) && !node.qualifier && node.pos >= 0) {
      const symbol = this.checker.getSymbolAtLocation(
        ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument,
      );
      if (symbol) this.reach({ symbol, from, exportedBy });
    }
    ts.forEachChild(node, (child) => this.visitNode({ node: child, from, exportedBy }));
  }
}

/** Every library type reachable from the exports of `packages`, sorted. */
export function findThirdPartyTypes({
  packages,
  root,
}: {
  packages: ApiReportPackage[];
  root: string;
}): ThirdPartyTypeUse[] {
  const program = ts.createProgram({
    rootNames: [...new Set(packages.flatMap((pkg) => pkg.entries.map((entry) => entry.file)))],
    options: COMPILER_OPTIONS,
  });
  const checker = program.getTypeChecker();
  const walker = new ContractWalker(program, checker, root);
  for (const pkg of packages) {
    for (const entry of pkg.entries) {
      const source = program.getSourceFile(entry.file);
      const module = source ? checker.getSymbolAtLocation(source) : undefined;
      for (const symbol of module ? checker.getExportsOfModule(module) : []) {
        const subpath = entry.subpath === "." ? "" : entry.subpath.slice(1);
        walker.addExport({ symbol, exportedBy: `${pkg.name}${subpath}: ${symbol.name}` });
      }
    }
  }
  walker.walk();
  return [...walker.uses.values()].toSorted((a, b) =>
    `${a.library} ${a.file} ${a.declaration} ${a.typeName}`.localeCompare(
      `${b.library} ${b.file} ${b.declaration} ${b.typeName}`,
    ),
  );
}
