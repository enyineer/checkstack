import ts from "typescript";

/** How a module specifier is used in a source file. */
export type ImportUseKind =
  | "named"
  | "namespace"
  | "default"
  | "side-effect"
  | "dynamic"
  | "re-export";

export interface ImportedName {
  /** Name as exported by the host module (`default` for a default import). */
  name: string;
  /** `import type { X }` or `import { type X }`. */
  typeOnly: boolean;
  line: number;
  column: number;
}

export interface ImportUse {
  /** Full specifier, e.g. `@checkstack/ui` or `@checkstack/ui/code-editor`. */
  specifier: string;
  kind: ImportUseKind;
  file: string;
  line: number;
  column: number;
  /** Named / default imports and named re-exports. */
  names: ImportedName[];
  /** For `import * as ns`: members accessed through `ns.member`. */
  namespaceMembers: ImportedName[];
  /** `import type * as ns` or `import type X from`. */
  typeOnly: boolean;
}

const HOST_PREFIX = "@checkstack/";

function position({
  sourceFile,
  node,
}: {
  sourceFile: ts.SourceFile;
  node: ts.Node;
}): { line: number; column: number } {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  );
  return { line: line + 1, column: character + 1 };
}

function scriptKind({ file }: { file: string }): ts.ScriptKind {
  if (file.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (file.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/** Collects `alias.member` accesses (value and type positions) of a namespace import. */
function collectNamespaceMembers({
  sourceFile,
  alias,
}: {
  sourceFile: ts.SourceFile;
  alias: string;
}): ImportedName[] {
  const members: ImportedName[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === alias
    ) {
      members.push({
        name: node.name.text,
        typeOnly: false,
        ...position({ sourceFile, node: node.name }),
      });
    } else if (
      ts.isQualifiedName(node) &&
      ts.isIdentifier(node.left) &&
      node.left.text === alias
    ) {
      members.push({
        name: node.right.text,
        typeOnly: true,
        ...position({ sourceFile, node: node.right }),
      });
    } else if (
      ts.isElementAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === alias &&
      ts.isStringLiteralLike(node.argumentExpression)
    ) {
      members.push({
        name: node.argumentExpression.text,
        typeOnly: false,
        ...position({ sourceFile, node: node.argumentExpression }),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return members;
}

/**
 * Finds every use of a `@checkstack/*` module specifier in a source file:
 * named, default, namespace and side-effect imports, `export ... from`,
 * dynamic `import()` and `import x = require()`. Pure: takes the text, returns
 * the uses with 1-based line and column.
 */
export function scanImports({
  file,
  sourceText,
}: {
  file: string;
  sourceText: string;
}): ImportUse[] {
  const sourceFile = ts.createSourceFile(
    file,
    sourceText,
    ts.ScriptTarget.ESNext,
    true,
    scriptKind({ file }),
  );
  const uses: ImportUse[] = [];

  const push = ({
    specifier,
    node,
    kind,
    names = [],
    namespaceMembers = [],
    typeOnly = false,
  }: {
    specifier: string;
    node: ts.Node;
    kind: ImportUseKind;
    names?: ImportedName[];
    namespaceMembers?: ImportedName[];
    typeOnly?: boolean;
  }): void => {
    if (!specifier.startsWith(HOST_PREFIX)) return;
    uses.push({
      specifier,
      kind,
      file,
      ...position({ sourceFile, node }),
      names,
      namespaceMembers,
      typeOnly,
    });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      const clause = node.importClause;
      const declarationTypeOnly = clause?.isTypeOnly ?? false;
      if (!clause) {
        push({ specifier, node, kind: "side-effect" });
      }
      if (clause) {
        if (clause.name) {
          push({
            specifier,
            node: clause.name,
            kind: "default",
            names: [
              {
                name: "default",
                typeOnly: declarationTypeOnly,
                ...position({ sourceFile, node: clause.name }),
              },
            ],
            typeOnly: declarationTypeOnly,
          });
        }
        const bindings = clause.namedBindings;
        if (bindings && ts.isNamespaceImport(bindings)) {
          push({
            specifier,
            node: bindings,
            kind: "namespace",
            namespaceMembers: collectNamespaceMembers({
              sourceFile,
              alias: bindings.name.text,
            }),
            typeOnly: declarationTypeOnly,
          });
        } else if (bindings) {
          push({
            specifier,
            node: bindings,
            kind: "named",
            names: bindings.elements.map((element) => ({
              name: (element.propertyName ?? element.name).text,
              typeOnly: declarationTypeOnly || element.isTypeOnly,
              ...position({ sourceFile, node: element }),
            })),
            typeOnly: declarationTypeOnly,
          });
        }
      }
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const exportClause = node.exportClause;
      const names =
        exportClause && ts.isNamedExports(exportClause)
          ? exportClause.elements.map((element) => ({
              name: (element.propertyName ?? element.name).text,
              typeOnly: node.isTypeOnly || element.isTypeOnly,
              ...position({ sourceFile, node: element }),
            }))
          : [];
      push({
        specifier: node.moduleSpecifier.text,
        node,
        kind: "re-export",
        names,
        typeOnly: node.isTypeOnly,
      });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      push({ specifier: node.arguments[0].text, node, kind: "dynamic" });
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteralLike(node.moduleReference.expression)
    ) {
      push({
        specifier: node.moduleReference.expression.text,
        node,
        kind: "side-effect",
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return uses;
}

/** Splits `@checkstack/ui/code-editor` into `{ packageName, subpath: "./code-editor" }`. */
export function splitSpecifier({ specifier }: { specifier: string }): {
  packageName: string;
  subpath: string;
} {
  const [scope = "", name = "", ...rest] = specifier.split("/");
  return {
    packageName: `${scope}/${name}`,
    subpath: rest.length > 0 ? `./${rest.join("/")}` : ".",
  };
}
