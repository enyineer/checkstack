/**
 * PURE logic of the "no false all-clear" guard.
 *
 * A component that reads data and renders an EMPTY state ("No open problems",
 * "No incidents yet", `<EmptyState>`, `emptyTitle=`) must handle the read's
 * `error` state: a monitoring product that shows "nothing is wrong" because a
 * read FAILED (a 403, a network error, a 500) gives a false all-clear. The
 * gate-fused read (`useGatedQuery`) hands out `data` only in its `ready` state,
 * so the type system already keeps a denied or failed read away from the data;
 * this guard closes the remaining gap: falling back to an empty value
 * (`readyData(read) ?? []`, `read.state === "ready" ? read.data : []`) and
 * rendering the empty state without ever looking at `error`.
 *
 * Detection (TypeScript AST, per top-level declaration of a file):
 * - a READ is a variable bound to `<x>.useGatedQuery(...)`,
 *   `useAllPagesQuery(...)` or `useGatedCustomQuery(...)`;
 * - an EMPTY STATE is a JSX element whose name ends in `EmptyState`, a JSX
 *   attribute named `emptyTitle` / `emptyMessage` / `emptyText` /
 *   `emptyLabel` / `emptyDescription` / `emptyState` (or `empty` on anything
 *   but `QueryBoundary`, which handles errors itself), or JSX text that opens
 *   with "No <word>" (the "No open problems" line variant);
 * - a read is HANDLED when the declaration compares its `state` with
 *   `"error"` (`===`, `!==`, a `switch` case), or passes the read itself on
 *   (a JSX attribute such as `<QueryBoundary query={read}>`, an argument, an
 *   array element), which delegates the ladder.
 *
 * A declaration that renders an empty state with an unhandled read is a
 * violation. So is a declaration with an unhandled read that renders another
 * declaration of the same file which renders an empty state (the read is
 * passed down as plain data). A read may opt out ONLY with a
 * `// false-all-clear-safe: <reason>` comment on the line(s) above it, for a
 * read that provably cannot fail into the empty state.
 */

import ts from "typescript";

export interface FalseAllClear {
  file: string;
  line: number;
  /** The read variable that is not error-handled. */
  read: string;
  /** What empty state it can fall into. */
  empty: string;
}

const READ_CALLS = new Set(["useGatedQuery", "useAllPagesQuery", "useGatedCustomQuery"]);
const EMPTY_ATTRIBUTES = new Set([
  "emptyTitle",
  "emptyMessage",
  "emptyText",
  "emptyLabel",
  "emptyDescription",
  "emptyState",
]);
const SAFE_MARKER = /false-all-clear-safe:\s*\S/;
const EMPTY_TEXT = /^\s*No [a-z]/;

interface ReadBinding {
  name: string;
  node: ts.Node;
}

interface Unit {
  /** Names the declaration binds (a component / hook name). */
  names: string[];
  node: ts.Node;
}

function callName(call: ts.CallExpression): string | undefined {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return undefined;
}

/** Unwrap `await`, parentheses, `as` and `!` around an initializer. */
function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function topLevelUnits(sourceFile: ts.SourceFile): Unit[] {
  const units: Unit[] = [];
  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement)) {
      units.push({ names: statement.name ? [statement.name.text] : [], node: statement });
    } else if (ts.isVariableStatement(statement)) {
      const names = statement.declarationList.declarations.flatMap((declaration) =>
        ts.isIdentifier(declaration.name) ? [declaration.name.text] : [],
      );
      units.push({ names, node: statement });
    } else if (ts.isClassDeclaration(statement)) {
      units.push({ names: statement.name ? [statement.name.text] : [], node: statement });
    } else if (ts.isExportAssignment(statement)) {
      units.push({ names: [], node: statement });
    }
  }
  return units;
}

function isSafeMarked({
  node,
  sourceFile,
}: {
  node: ts.Node;
  sourceFile: ts.SourceFile;
}): boolean {
  // The comment sits above the declaration statement the read is bound in.
  let statement: ts.Node = node;
  while (statement.parent && !ts.isVariableStatement(statement) && !ts.isSourceFile(statement.parent)) {
    statement = statement.parent;
  }
  const ranges = ts.getLeadingCommentRanges(sourceFile.text, statement.getFullStart()) ?? [];
  return ranges.some((range) => SAFE_MARKER.test(sourceFile.text.slice(range.pos, range.end)));
}

function readBindings(unit: ts.Node): ReadBinding[] {
  const reads: ReadBinding[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      const initializer = unwrap(node.initializer);
      if (ts.isCallExpression(initializer)) {
        const name = callName(initializer);
        if (name && READ_CALLS.has(name)) reads.push({ name: node.name.text, node });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(unit);
  return reads;
}

function jsxTagName(node: ts.JsxOpeningLikeElement): string {
  return node.tagName.getText();
}

/** The first empty-state rendering in a declaration, described, or undefined. */
function emptyStateIn(unit: ts.Node): string | undefined {
  let found: string | undefined;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = jsxTagName(node);
      if (tag.endsWith("EmptyState")) {
        found = `<${tag}>`;
        return;
      }
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute)) continue;
        const name = attribute.name.getText();
        if (EMPTY_ATTRIBUTES.has(name) || (name === "empty" && tag !== "QueryBoundary")) {
          found = `<${tag} ${name}=...>`;
          return;
        }
      }
    }
    if (ts.isJsxText(node) && EMPTY_TEXT.test(node.text)) {
      found = `"${node.text.trim()}"`;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(unit);
  return found;
}

function isErrorLiteral(node: ts.Node): boolean {
  return ts.isStringLiteralLike(node) && node.text === "error";
}

/** `<read>.state` */
function isStateOf({ node, read }: { node: ts.Node; read: string }): boolean {
  return (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === "state" &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === read
  );
}

/** Whether the declaration handles the read's error state (or delegates it). */
function handlesError({ unit, read }: { unit: ts.Node; read: string }): boolean {
  let handled = false;
  const visit = (node: ts.Node): void => {
    if (handled) return;
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      const equality =
        operator === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        operator === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        operator === ts.SyntaxKind.EqualsEqualsToken ||
        operator === ts.SyntaxKind.ExclamationEqualsToken;
      if (
        equality &&
        ((isStateOf({ node: node.left, read }) && isErrorLiteral(node.right)) ||
          (isStateOf({ node: node.right, read }) && isErrorLiteral(node.left)))
      ) {
        handled = true;
        return;
      }
    }
    if (
      ts.isSwitchStatement(node) &&
      isStateOf({ node: node.expression, read }) &&
      node.caseBlock.clauses.some(
        (clause) => ts.isCaseClause(clause) && isErrorLiteral(clause.expression),
      )
    ) {
      handled = true;
      return;
    }
    // The read itself handed on: a JSX attribute value, a call argument, an
    // array element, a property value or a spread. Whoever receives it handles
    // the ladder (and is checked in its own declaration).
    if (ts.isIdentifier(node) && node.text === read) {
      const parent = node.parent;
      const passed =
        (ts.isJsxExpression(parent) && parent.parent && ts.isJsxAttribute(parent.parent)) ||
        (ts.isCallExpression(parent) &&
          parent.arguments.includes(node) &&
          // `readyData(read)` drops the error state: it does not handle it.
          callName(parent) !== "readyData") ||
        ts.isArrayLiteralExpression(parent) ||
        (ts.isPropertyAssignment(parent) && parent.initializer === node) ||
        ts.isShorthandPropertyAssignment(parent) ||
        ts.isSpreadElement(parent) ||
        ts.isSpreadAssignment(parent) ||
        (ts.isReturnStatement(parent) && parent.expression === node) ||
        (ts.isArrowFunction(parent) && parent.body === node);
      if (passed) {
        handled = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(unit);
  return handled;
}

/** JSX tag names a declaration renders. */
function renderedTags(unit: ts.Node): Set<string> {
  const tags = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      tags.add(jsxTagName(node));
    }
    ts.forEachChild(node, visit);
  };
  visit(unit);
  return tags;
}

/** Every false all-clear in ONE source file. */
export function findFalseAllClears({
  file,
  source,
}: {
  file: string;
  source: string;
}): FalseAllClear[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const units = topLevelUnits(sourceFile);
  const emptyByName = new Map<string, string>();
  const emptyByUnit = new Map<ts.Node, string>();
  for (const unit of units) {
    const empty = emptyStateIn(unit.node);
    if (!empty) continue;
    emptyByUnit.set(unit.node, empty);
    for (const name of unit.names) emptyByName.set(name, empty);
  }
  const found: FalseAllClear[] = [];
  for (const unit of units) {
    const reads = readBindings(unit.node).filter(
      (read) =>
        !handlesError({ unit: unit.node, read: read.name }) &&
        !isSafeMarked({ node: read.node, sourceFile }),
    );
    if (reads.length === 0) continue;
    let empty = emptyByUnit.get(unit.node);
    if (!empty) {
      for (const tag of renderedTags(unit.node)) {
        const child = emptyByName.get(tag);
        if (child && !unit.names.includes(tag)) {
          empty = `${child} (via <${tag}>)`;
          break;
        }
      }
    }
    if (!empty) continue;
    for (const read of reads) {
      found.push({
        file,
        line: sourceFile.getLineAndCharacterOfPosition(read.node.getStart()).line + 1,
        read: read.name,
        empty,
      });
    }
  }
  return found;
}
