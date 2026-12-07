/**
 * Pure logic for `bun run check:story-coverage`: every exported React component
 * under `core/ui/src/components` must appear in a Storybook story, or be listed
 * (with a reason) in `core/ui/story-coverage-allowlist.json`.
 *
 * A component is "covered" when a `*.stories.tsx` file imports it by name, or a
 * story file is named after it (`Card.stories.tsx` covers `Card`).
 */

import ts from "typescript";
import { z } from "zod";

export const storyCoverageAllowlistSchema = z.object({
  $comment: z.string().optional(),
  /** Component name -> why it intentionally has no story. */
  components: z.record(z.string(), z.string().min(1)),
});

export type StoryCoverageAllowlist = z.infer<
  typeof storyCoverageAllowlistSchema
>;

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
  /** Components with no story and no allowlist entry (CI failure). */
  missing: ComponentEntry[];
  /** Allowlist entries that now have a story or no longer exist (CI failure). */
  stale: { name: string; reason: "covered" | "unknown" }[];
  covered: number;
  allowlisted: number;
}

export function evaluateStoryCoverage({
  components,
  coveredNames,
  allowlist,
}: {
  components: ComponentEntry[];
  coveredNames: ReadonlySet<string>;
  allowlist: StoryCoverageAllowlist;
}): StoryCoverageReport {
  const allowed = allowlist.components;
  const known = new Set(components.map((component) => component.name));
  const missing: ComponentEntry[] = [];
  let covered = 0;
  let allowlisted = 0;
  for (const component of components) {
    if (coveredNames.has(component.name)) covered++;
    else if (component.name in allowed) allowlisted++;
    else missing.push(component);
  }
  const stale: StoryCoverageReport["stale"] = [];
  for (const name of Object.keys(allowed).toSorted()) {
    if (!known.has(name)) stale.push({ name, reason: "unknown" });
    else if (coveredNames.has(name)) stale.push({ name, reason: "covered" });
  }
  missing.sort((a, b) => a.name.localeCompare(b.name));
  return { missing, stale, covered, allowlisted };
}

export function formatStoryCoverage({
  report,
}: {
  report: StoryCoverageReport;
}): string[] {
  const lines: string[] = [];
  if (report.missing.length > 0) {
    lines.push(
      `✗ ${report.missing.length} exported @checkstack/ui component(s) have no Storybook story:`,
    );
    for (const entry of report.missing) {
      lines.push(`  - ${entry.name} (${entry.file})`);
    }
    lines.push(
      "",
      "  Add a story under core/ui/stories/ that imports the component, or - only for an",
      "  intentional exception - list it with a reason in core/ui/story-coverage-allowlist.json.",
    );
  }
  if (report.stale.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push("✗ Stale entries in core/ui/story-coverage-allowlist.json:");
    for (const entry of report.stale) {
      lines.push(
        entry.reason === "covered"
          ? `  - ${entry.name}: now has a story, remove it from the allowlist`
          : `  - ${entry.name}: no exported component with this name, remove it`,
      );
    }
  }
  if (lines.length === 0) {
    lines.push(
      `✓ Story coverage holds: ${report.covered} component(s) covered, ${report.allowlisted} allowlisted.`,
    );
  }
  return lines;
}
