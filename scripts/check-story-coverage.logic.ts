/**
 * Pure logic for `bun run check:story-coverage`: every exported React component
 * under `core/ui/src/components` must appear in a Storybook story. There is no
 * allowlist: an internal part that needs no story of its own is not exported.
 *
 * A component is "covered" when a `*.stories.tsx` file imports it by name, or a
 * story file is named after it (`Card.stories.tsx` covers `Card`).
 */

import ts from "typescript";

const COMPONENT_WRAPPERS = new Set(["forwardRef", "memo", "lazy"]);

function isPascalCase(name: string): boolean {
  return /^[A-Z][A-Za-z0-9]*$/.test(name) && /[a-z]/.test(name);
}

function hasExportModifier(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    )
  );
}

function calleeName(expression: ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return undefined;
}

/** Is this initializer a component (function, arrow, forwardRef/memo call)? */
function isComponentInitializer(initializer: ts.Expression | undefined): boolean {
  if (!initializer) return false;
  let expression = initializer;
  while (
    ts.isAsExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isParenthesizedExpression(expression)
  ) {
    expression = expression.expression;
  }
  if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) {
    return true;
  }
  if (ts.isCallExpression(expression)) {
    const name = calleeName(expression.expression);
    return name !== undefined && COMPONENT_WRAPPERS.has(name);
  }
  return false;
}

/**
 * Exported component names declared in one module (not re-exports). Detects
 * `export function Foo`, `export const Foo = (...) =>`, `export const Foo =
 * forwardRef(...)` / `memo(...)`, and `export { Foo }` of such a local.
 */
export function exportedComponents({
  fileName,
  sourceText,
}: {
  fileName: string;
  sourceText: string;
}): string[] {
  const source = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const localComponents = new Set<string>();
  const exported = new Set<string>();

  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      const name = statement.name.text;
      if (!isPascalCase(name)) continue;
      localComponents.add(name);
      if (hasExportModifier(statement)) exported.add(name);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) continue;
        const name = declaration.name.text;
        if (!isPascalCase(name)) continue;
        if (!isComponentInitializer(declaration.initializer)) continue;
        localComponents.add(name);
        if (hasExportModifier(statement)) exported.add(name);
      }
    }
  }

  for (const statement of source.statements) {
    if (
      ts.isExportDeclaration(statement) &&
      !statement.moduleSpecifier &&
      !statement.isTypeOnly &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) {
        if (element.isTypeOnly) continue;
        const local = (element.propertyName ?? element.name).text;
        if (localComponents.has(local)) exported.add(element.name.text);
      }
    }
  }

  return [...exported].toSorted();
}

/** Names a story file covers: its named imports plus its own basename. */
export function storyCoveredNames({
  fileName,
  sourceText,
}: {
  fileName: string;
  sourceText: string;
}): string[] {
  const source = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const names = new Set<string>();
  const base = fileName.split("/").pop()?.replace(/\.stories\.[jt]sx?$/, "");
  if (base) names.add(base);
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) continue;
    if (clause.name) names.add(clause.name.text);
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (element.isTypeOnly) continue;
        names.add((element.propertyName ?? element.name).text);
      }
    }
  }
  return [...names].toSorted();
}

export interface ComponentEntry {
  name: string;
  /** Repo-relative source file. */
  file: string;
}

export interface StoryCoverageReport {
  /** Components with no story (CI failure). */
  missing: ComponentEntry[];
  covered: number;
}

export function evaluateStoryCoverage({
  components,
  coveredNames,
}: {
  components: ComponentEntry[];
  coveredNames: ReadonlySet<string>;
}): StoryCoverageReport {
  const missing = components
    .filter((component) => !coveredNames.has(component.name))
    .toSorted((a, b) => a.name.localeCompare(b.name));
  return { missing, covered: components.length - missing.length };
}

export function formatStoryCoverage({
  report,
}: {
  report: StoryCoverageReport;
}): string[] {
  if (report.missing.length === 0) {
    return [`✓ Story coverage holds: ${report.covered} component(s) covered.`];
  }
  return [
    `✗ ${report.missing.length} exported @checkstack/ui component(s) have no Storybook story:`,
    ...report.missing.map((entry) => `  - ${entry.name} (${entry.file})`),
    "",
    "  Add a story under core/ui/stories/ that renders the component. An internal",
    "  part used only inside its own module should not be exported instead.",
  ];
}
