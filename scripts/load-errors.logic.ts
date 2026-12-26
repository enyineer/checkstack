/**
 * What `load-errors.guard.test.ts` looks for in a screen, shared with the guard
 * of the plugins the scaffolder writes (`scaffold-templates.guard.test.ts`).
 */

import ts from "typescript";

export function withoutComments({ source }: { source: string }): string {
  return source.replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/^[ \t]*\/\/.*$/gm, "");
}

/** `extractErrorMessage`, or an error's message inside braces (rendered or in a template). */
export function printsRawText({ source }: { source: string }): boolean {
  if (source.includes("extractErrorMessage")) return true;
  return source
    .split("\n")
    .some((line) => /[eE]rror\.message\b/.test(line) && /\{[^{}]*[eE]rror\.message\b[^{}]*\}/.test(line));
}

/** A page shows the skeleton of what it becomes, not a spinner. */
export function loadsPageWithSpinner({ file, source }: { file: string; source: string }): boolean {
  return file.includes("/pages/") && /<LoadingSpinner\b/.test(source);
}

const RETRY_WORDS = /^(?:Retry|Try again)$/;
const LOAD_WORDS = /\b(?:could not|couldn[’']t|cannot|can[’']t|failed to|unable to) (?:be )?load/i;

/**
 * The places where a screen builds the "could not be loaded" message itself: a
 * button that says "Retry" or "Try again", or a line of its own that says
 * something could not be loaded. `QueryErrorState` has both, and knows the
 * difference between a fault, a lost connection and a refusal. Texts handed to a
 * prop (the placeholder of a select, the summary of a section) are no message.
 */
export function ownLoadErrors({ source }: { source: string }): string[] {
  const root = ts.createSourceFile("screen.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const look = (text: string): void => {
    const words = text
      .replaceAll(/&(?:apos|rsquo);/g, "'")
      .replaceAll(/\s+/g, " ")
      .trim();
    if (RETRY_WORDS.test(words) || LOAD_WORDS.test(words)) found.push(words);
  };
  /** `content`: inside the children of an element, not in a prop or in plain code. */
  const visit = (node: ts.Node, content: boolean): void => {
    if (ts.isJsxText(node)) return look(node.text);
    if (content && ts.isStringLiteralLike(node)) return look(node.text);
    if (content && ts.isCallExpression(node) && node.expression.getText(root) === "loadErrorText") {
      found.push(node.getText(root));
      return;
    }
    const inside = ts.isJsxExpression(node)
      ? !ts.isJsxAttribute(node.parent)
      : content && !ts.isJsxAttributes(node) && !ts.isFunctionLike(node) && !ts.isBinaryExpression(node);
    ts.forEachChild(node, (child) => visit(child, inside || (content && ts.isBinaryExpression(node) && child === node.right)));
  };
  visit(root, false);
  return found;
}
