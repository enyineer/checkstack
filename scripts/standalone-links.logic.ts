/**
 * Finds text links that stand alone (a list entry, a table cell, "Open run" at
 * the end of a row) but only have the height of their text, which a finger
 * misses. A link inside a sentence keeps the line height, as WCAG allows.
 */
import ts from "typescript";

export interface SmallLink {
  line: number;
  /** Where the `linkClass` identifier starts and ends. */
  start: number;
  end: number;
}

const MARKER = /sentence-link: \S+/;

/** Whether an expression between two JSX children can put words there (`{" "}`, `{open ? " and " : null}`). */
function hasWords(node: ts.Node): boolean {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return false;
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return true;
  if (ts.isConditionalExpression(node)) return hasWords(node.whenTrue) || hasWords(node.whenFalse);
  if (ts.isBinaryExpression(node)) {
    const { kind } = node.operatorToken;
    const isLogical =
      kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      kind === ts.SyntaxKind.BarBarToken ||
      kind === ts.SyntaxKind.QuestionQuestionToken ||
      kind === ts.SyntaxKind.PlusToken;
    return isLogical && (hasWords(node.right) || (kind === ts.SyntaxKind.PlusToken && hasWords(node.left)));
  }
  if (ts.isCallExpression(node) || ts.isPropertyAccessExpression(node)) return false;
  return node.getChildren().some((child) => hasWords(child));
}

/** Whether words stand right beside the element in its parent. */
function isInSentence(element: ts.Node): boolean {
  let child = element;
  while (
    ts.isParenthesizedExpression(child.parent) ||
    ts.isConditionalExpression(child.parent) ||
    ts.isBinaryExpression(child.parent) ||
    ts.isJsxExpression(child.parent)
  ) {
    child = child.parent;
  }
  const { parent } = child;
  if (!ts.isJsxElement(parent) && !ts.isJsxFragment(parent)) return false;
  return parent.children.some(
    (sibling) =>
      sibling !== child &&
      ((ts.isJsxText(sibling) && sibling.text.trim() !== "") ||
        (ts.isJsxExpression(sibling) && hasWords(sibling))),
  );
}

export function findSmallLinks({ source, fileName }: { source: string; fileName: string }): SmallLink[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = source.split("\n");
  const links: SmallLink[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attribute = node.attributes.properties.find(
        (entry) => ts.isJsxAttribute(entry) && entry.name.getText() === "className",
      );
      const identifier = attribute && findLinkClass(attribute);
      if (attribute && identifier && !attribute.getText().includes("touch")) {
        const element = ts.isJsxOpeningElement(node) ? node.parent : node;
        const line = file.getLineAndCharacterOfPosition(node.getStart()).line;
        const marked = [lines[line - 1], lines[line - 2]].some((text) => text !== undefined && MARKER.test(text));
        if (!marked && !isInSentence(element)) {
          links.push({ line: line + 1, start: identifier.getStart(), end: identifier.getEnd() });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return links;
}

function findLinkClass(node: ts.Node): ts.Identifier | undefined {
  if (ts.isIdentifier(node) && node.text === "linkClass") return node;
  return ts.forEachChild(node, findLinkClass);
}
