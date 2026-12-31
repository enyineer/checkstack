import ts from "typescript";

/**
 * Finds a sentence that is written by hand although a helper writes it, so the
 * same thing reads the same everywhere. See shared-sentences.test.ts.
 */

export type SentenceRule =
  | "load-error"
  | "confirm-question"
  | "required-field"
  | "success-toast"
  | "failure-toast"
  | "missing-value"
  | "full-stop";

export const SENTENCE_ADVICE: Record<SentenceRule, string> = {
  "load-error": "use loadErrorText({ thing }) from @checkstack/common, or QueryErrorState",
  "confirm-question": "ask through useConfirm(): confirmDelete, confirmAction or confirmDiscard",
  "required-field": "use requiredMessage({ field, verb }) from @checkstack/common",
  "success-toast":
    'use doneText({ thing, done }) or CHANGES_SAVED from @checkstack/common; any other text is one sentence with a full stop, without "successfully" and "!"',
  "failure-toast": 'start with "Could not", without a full stop: the toast adds the reason after it',
  "missing-value": "use <NoValue /> from @checkstack/ui, or NO_VALUE where only text fits",
  "full-stop": "a sentence under a title or next to a field ends with a full stop",
};

export interface SentenceHit {
  rule: SentenceRule;
  line: number;
  text: string;
}

const LOAD_ERROR = /\b(?:could not|couldn[’']t|failed to|unable to|cannot) load\b|could(?: not|n[’']t) be loaded/i;
const REQUIRED = /\b(?:is|are) required\b/i;
const MISSING = /^(?:[-–—]|n\/a|N\/A)$/;
/** Page and section texts. A menu row or a badge shows a few words, no sentence. */
const SENTENCE_PROPS = new Set(["subtitle", "description"]);
const SENTENCE_ELEMENTS =
  /^(?:PageLayout|SettingsPageLayout|EmptyState|EditorSection|SectionCard|FormSection|SettingRow|ConnectorSetupLayout|AuthCardHeader)$/;
const SENTENCE_TEXT_ELEMENTS = /^(?:CardDescription|DialogDescription|SheetDescription|AlertDialogDescription)$/;

/** The static text of a value, `…` where a part is computed. Undefined when it is not a text. */
function textOf(node: ts.Expression): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node))
    return node.head.text + node.templateSpans.map((span) => `…${span.literal.text}`).join("");
  if (ts.isParenthesizedExpression(node)) return textOf(node.expression);
  return undefined;
}

/** Every text a value can turn into: both sides of a ternary, of `??`, of `||`. */
function textsOf(node: ts.Expression): Array<{ node: ts.Expression; text: string }> {
  if (ts.isParenthesizedExpression(node)) return textsOf(node.expression);
  if (ts.isConditionalExpression(node)) return [...textsOf(node.whenTrue), ...textsOf(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return [...textsOf(node.left), ...textsOf(node.right)];
  if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) return textsOf(node.body);
  const text = textOf(node);
  return text === undefined ? [] : [{ node, text }];
}

const nameOf = (node: ts.PropertyAssignment | ts.JsxAttribute): string =>
  ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : node.name.getText();

const endsAsSentence = (text: string): boolean => /[.?…]$/.test(text.trim());

export function sentenceHitsIn({ file, source }: { file: string; source: string }): SentenceHit[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const hits: SentenceHit[] = [];
  const add = ({ rule, node, text }: { rule: SentenceRule; node: ts.Node; text: string }) => {
    hits.push({
      rule,
      line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      text: text.replaceAll(/\s+/g, " ").trim(),
    });
  };

  const readDone = ({ node, text }: { node: ts.Node; text: string }) => {
    if (!/[.]$/.test(text) || /successful|!/i.test(text) || /\b(?:created|deleted)\.$/.test(text))
      add({ rule: "success-toast", node, text });
  };

  const readToast = (toast: ts.ObjectLiteralExpression) => {
    for (const property of toast.properties) {
      if (!ts.isPropertyAssignment(property)) continue;
      const name = nameOf(property);
      if (name !== "ok" && name !== "fail") continue;
      for (const { node, text } of textsOf(property.initializer)) {
        if (name === "ok") readDone({ node, text });
        if (name === "fail" && (/[.!]$/.test(text) || !/\b[Cc]ould not\b|^…/.test(text))) add({ rule: "failure-toast", node, text });
      }
    }
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) || ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
      const text = ts.isJsxText(node) ? node.text.replaceAll(/\s+/g, " ").trim() : (textOf(node) ?? "");
      if (LOAD_ERROR.test(text)) add({ rule: "load-error", node, text });
      if (/^Discard (?:changes|your changes)?\??$|\bAre you sure\b/.test(text) || (/^(?:Delete|Remove|Revoke|Disconnect) .*\?$/.test(text)))
        add({ rule: "confirm-question", node, text });
      if (REQUIRED.test(text)) add({ rule: "required-field", node, text });
      // Only where it can be shown: compared, joined and split dashes are data.
      const shown =
        ts.isJsxText(node) ||
        ts.isJsxExpression(node.parent) ||
        ts.isReturnStatement(node.parent) ||
        ts.isConditionalExpression(node.parent) ||
        (ts.isBinaryExpression(node.parent) &&
          [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(node.parent.operatorToken.kind));
      if (shown && MISSING.test(text)) add({ rule: "missing-value", node, text });
    }
    if (ts.isCallExpression(node) && /^toast\.success$/.test(node.expression.getText()) && node.arguments[0])
      for (const { node: at, text } of textsOf(node.arguments[0])) readDone({ node: at, text });
    if (ts.isPropertyAssignment(node) && nameOf(node) === "toast" && ts.isObjectLiteralExpression(node.initializer))
      readToast(node.initializer);
    if (ts.isJsxAttribute(node) && SENTENCE_PROPS.has(nameOf(node)) && node.initializer) {
      const owner = node.parent.parent.tagName.getText();
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      if (SENTENCE_ELEMENTS.test(owner) && value && ts.isExpression(value))
        for (const { node: at, text } of textsOf(value))
          if (/ .* /.test(text) && !endsAsSentence(text)) add({ rule: "full-stop", node: at, text });
    }
    if (ts.isJsxElement(node) && SENTENCE_TEXT_ELEMENTS.test(node.openingElement.tagName.getText())) {
      const last = node.children.findLast((child) => !ts.isJsxText(child) || child.text.trim() !== "");
      if (last && ts.isJsxText(last) && !endsAsSentence(last.text)) add({ rule: "full-stop", node: last, text: last.text });
    }
    // A message about a field: `{ anchor, message }`, `{ field, message }`.
    if (ts.isPropertyAssignment(node) && nameOf(node) === "message" && ts.isObjectLiteralExpression(node.parent)) {
      const siblings = new Set(
        node.parent.properties.flatMap((p) => (p.name && ts.isIdentifier(p.name) ? [p.name.text] : [])),
      );
      if (["anchor", "field", "section", "fieldId"].some((name) => siblings.has(name)))
        for (const { node: at, text } of textsOf(node.initializer))
          if (/ /.test(text) && !endsAsSentence(text)) add({ rule: "full-stop", node: at, text });
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return hits;
}
