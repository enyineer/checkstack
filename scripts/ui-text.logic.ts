import ts from "typescript";

/**
 * Finds the text a person reads in a source file: labels, titles, help texts,
 * messages, button and link text. Comments, log lines, developer errors, ids
 * and descriptions written for the API reference or an AI tool are not read.
 */

/** Properties and JSX attributes whose value is shown to people. */
const TEXT_KEYS = new Set([
  "actionLabel",
  "aria-label",
  "ariaLabel",
  "cancelLabel",
  "caption",
  "conditionLabel",
  "confirmLabel",
  "description",
  "emptyDescription",
  "emptyTitle",
  "fallback",
  "header",
  "heading",
  "help",
  "helpText",
  "helperText",
  "hint",
  "intro",
  "label",
  "labelPlural",
  "loadingLabel",
  "message",
  "note",
  "placeholder",
  "plural",
  "promise",
  "recommendation",
  "searchPlaceholder",
  "singular",
  "submitLabel",
  "subtitle",
  "summary",
  "symptom",
  "text",
  "title",
  "tooltip",
  "unit",
]);

/**
 * Calls whose arguments nobody but a developer or an operator reading the log
 * sees, and properties whose object describes something for a machine.
 */
const TECHNICAL_CALLS =
  /^(pluginError|defineHook|createExtensionPoint|declareNonReactiveState|describe|meta)$|(^|\.)create(Observable)?(Counter|UpDownCounter|Gauge|Histogram)$|(^|\.)(debug|info|warn|error|log)$|^console\./;
/** `ai: { label }` is a tool title and is read; the rest of `ai` is for the model. */
const TECHNICAL_KEYS = new Set(["accessNote", "ai", "docs", "route", "openapi", "example", "examples", "generateSchema"]);

export interface UiText {
  text: string;
  line: number;
}

function keyOf(node: ts.PropertyAssignment | ts.JsxAttribute): string {
  const { name } = node;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return name.getText();
}

function isToast(call: ts.CallExpression): boolean {
  return /^toast\.(success|error|info|warning)$/.test(call.expression.getText());
}

/** An AI tool: its title is shown when it runs, its description is for the model. */
function isAiTool(object: ts.ObjectLiteralExpression): boolean {
  const names = new Set(
    object.properties.flatMap((property) =>
      property.name && ts.isIdentifier(property.name) ? [property.name.text] : [],
    ),
  );
  return names.has("id") && names.has("effect");
}

/** Every string literal a value can evaluate to: ternaries, `??`, templates. */
function literalsOf(node: ts.Node): ts.Node[] {
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return [node];
  if (ts.isConditionalExpression(node)) {
    return [...literalsOf(node.whenTrue), ...literalsOf(node.whenFalse)];
  }
  if (ts.isBinaryExpression(node)) {
    // `state !== "healthy"` compares with a value; it does not show it.
    const { kind } = node.operatorToken;
    if (
      kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
    ) {
      return [];
    }
    return [...literalsOf(node.left), ...literalsOf(node.right)];
  }
  if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) {
    return node.expression ? literalsOf(node.expression) : [];
  }
  if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) return literalsOf(node.body);
  return [];
}

function textOf(node: ts.Node): string {
  if (ts.isTemplateExpression(node)) {
    return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join("…");
  }
  return ts.isStringLiteralLike(node) ? node.text : "";
}

export function uiTextsIn({
  file,
  source,
  everySentence = false,
}: {
  file: string;
  source: string;
  /**
   * Read every string of two or more words too, whatever it is assigned to:
   * a returned sentence, a value in a map of words, a notification body.
   */
  everySentence?: boolean;
}): UiText[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: UiText[] = [];
  const add = ({ node, text }: { node: ts.Node; text: string }) => {
    const clean = text.replaceAll(/\s+/g, " ").trim();
    if (!/[A-Za-z]{2}/.test(clean)) return;
    // A key that is put together from an id: `collector:${id}`.
    if (/^[a-z][\w-]*:…$/.test(clean)) return;
    found.push({
      text: clean,
      line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
    });
  };
  const addValue = (value: ts.Node) => {
    for (const literal of literalsOf(value)) add({ node: literal, text: textOf(literal) });
  };

  const visit = (node: ts.Node, inMessages = false): void => {
    if (everySentence && (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node))) {
      const text = textOf(node).trim();
      if (/^[^{}<>=]+$/.test(text) && /\s/.test(text)) add({ node, text });
    }
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText(tree);
      if (isToast(node)) {
        for (const argument of node.arguments) addValue(argument);
      } else if (TECHNICAL_CALLS.test(name) || /\.(describe|meta)$/.test(name)) {
        // `z.string().describe("...")` hangs the field on the callee: keep going there.
        visit(node.expression, inMessages);
        if (name.endsWith(".meta")) for (const argument of node.arguments) visit(argument);
        return;
      }
      if (name === "defineMessages") {
        // `defineMessages({ plugin, messages: { ... } })`.
        const [options] = node.arguments;
        const messages =
          options && ts.isObjectLiteralExpression(options)
            ? options.properties.find(
                (property): property is ts.PropertyAssignment =>
                  ts.isPropertyAssignment(property) && keyOf(property) === "messages",
              )
            : undefined;
        if (messages) visit(messages.initializer, true);
        return;
      }
    }
    if (ts.isNewExpression(node) && node.expression.getText(tree).endsWith("Error")) return;
    if (ts.isThrowStatement(node)) return;
    if (ts.isPropertyAssignment(node)) {
      const key = keyOf(node);
      if (key === "ai" && ts.isObjectLiteralExpression(node.initializer)) {
        for (const property of node.initializer.properties) {
          if (ts.isPropertyAssignment(property) && keyOf(property) === "label") {
            addValue(property.initializer);
          }
        }
        return;
      }
      if (TECHNICAL_KEYS.has(key)) return;
      if (key === "description" && isAiTool(node.parent)) return;
      if (inMessages || TEXT_KEYS.has(key)) addValue(node.initializer);
    }
    if (ts.isJsxAttribute(node) && node.initializer && TEXT_KEYS.has(keyOf(node))) {
      addValue(node.initializer);
    }
    if (ts.isJsxText(node)) add({ node, text: node.text });
    if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
      for (const literal of literalsOf(node)) add({ node: literal, text: textOf(literal) });
    }
    ts.forEachChild(node, (child) => visit(child, inMessages));
  };
  visit(tree);
  return found;
}

/** The title and the headings of a docs page. */
export function docsHeadingsIn({ source }: { source: string }): UiText[] {
  const found: UiText[] = [];
  let fenced = false;
  for (const [index, line] of source.split("\n").entries()) {
    if (line.startsWith("```")) fenced = !fenced;
    if (fenced) continue;
    const text = /^(?:#{1,6} |title:)(.+)$/.exec(line)?.[1]?.trim();
    if (text) found.push({ text: text.replaceAll(/`[^`]*`/g, ""), line: index + 1 });
  }
  return found;
}
