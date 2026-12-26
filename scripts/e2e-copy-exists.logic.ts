/**
 * Pure helpers for the e2e copy guard: pull the text an e2e spec LOOKS FOR out
 * of its source, and decide whether the product still contains it.
 */

import ts from "typescript";
import { CONFIRM_ACTIONS, type ConfirmActionName } from "../core/ui/src/components/confirmActions.logic";
import { CHANGES_SAVED, doneText, loadErrorText, requiredMessage, resourceThing, type DoneVerb } from "../core/common/src/glossary";

export interface ExpectedCopy {
  /**
   * The text the spec looks for, with escapes resolved. Where it is built from
   * a value (`Upgrade ${name}?`), {@link HOLE} stands for the value.
   */
  text: string;
  /** 1-based line in the spec. */
  line: number;
  /**
   * Set for a button looked for with `exact`. Playwright then wants the whole
   * name, so "Uninstall" does not find "Uninstall plugin".
   */
  wholeButton?: boolean;
  /** Set for a regex: the fixed text of each alternative. One of them has to exist. */
  alternatives?: string[];
}

/** Stands for a value a spec puts into the text it looks for. */
export const HOLE = "{}";

/** Playwright locators and assertions whose first argument is user-visible copy. */
const TEXT_CALLS = new Set([
  "getByText",
  "getByLabel",
  "getByPlaceholder",
  "getByTitle",
  "getByAltText",
  "toContainText",
  "toHaveText",
]);

/**
 * Roles whose name the product writes. Only for these is a text followed
 * through a helper's parameter or a loop: a cell, a link or an option is
 * usually named by data the spec created itself.
 */
const PRODUCT_NAMED_ROLES = new Set(["button", "tab", "menuitem", "checkbox", "switch", "radio"]);

/** Shorter fixed text ("of", "Add") says nothing about whether the copy exists. */
const MIN_FRAGMENT_LETTERS = 5;

const letters = (text: string): number => text.replaceAll(/[^\p{L}]/gu, "").length;

/** Split `a|b` at the alternations that are not inside a group or a class. */
function splitAlternatives({ pattern }: { pattern: string }): string[] {
  const parts = [""];
  let depth = 0;
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index]!;
    if (char === "\\") {
      parts[parts.length - 1] += char + (pattern[++index] ?? "");
      continue;
    }
    if (char === "(" || char === "[") depth++;
    if (char === ")" || char === "]") depth--;
    if (char === "|" && depth === 0) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts;
}

/** The longest text one regex alternative matches literally. */
function fixedTextOf({ pattern }: { pattern: string }): string {
  const fragments = [""];
  const cut = (): void => void fragments.push("");
  const dropLast = (): void => {
    fragments[fragments.length - 1] = fragments.at(-1)!.slice(0, -1);
    cut();
  };
  let depth = 0;
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index]!;
    if (char === "\\") {
      const next = pattern[++index] ?? "";
      // `\d`, `\s`, `\b`: a class or a position. `\.`, `\(`: the character.
      if (depth === 0 && !/[a-zA-Z0-9]/.test(next)) fragments[fragments.length - 1] += next;
      else cut();
      continue;
    }
    if (char === "(" || char === "[") {
      depth++;
      cut();
      continue;
    }
    if (char === ")" || char === "]") {
      depth--;
      continue;
    }
    if (depth > 0) continue;
    if (char === "{") {
      dropLast();
      const end = pattern.indexOf("}", index);
      if (end === -1) break;
      index = end;
      continue;
    }
    if ("?*+".includes(char)) dropLast();
    else if ("^$.".includes(char)) cut();
    else fragments[fragments.length - 1] += char;
  }
  return fragments.toSorted((a, b) => letters(b) - letters(a))[0]!.trim();
}

/** What a regex literal looks for; undefined when an alternative has too little fixed text. */
function regexCopy({ literal }: { literal: string }): Omit<ExpectedCopy, "line"> | undefined {
  const pattern = literal.slice(1, literal.lastIndexOf("/"));
  const alternatives = splitAlternatives({ pattern }).map((part) => fixedTextOf({ pattern: part }));
  if (alternatives.some((text) => letters(text) < MIN_FRAGMENT_LETTERS)) return undefined;
  return { text: literal, alternatives };
}

const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)
    ? unwrap(node.expression)
    : node;

/** The value handed to `parameter` at every call of its function in this file. */
function argumentsFor({ parameter, name }: { parameter: ts.ParameterDeclaration; name: string }): ts.Expression[] {
  const owner = parameter.parent;
  const ownerName =
    ts.isFunctionDeclaration(owner) && owner.name
      ? owner.name.text
      : ts.isVariableDeclaration(owner.parent) && ts.isIdentifier(owner.parent.name)
        ? owner.parent.name.text
        : undefined;
  if (ownerName === undefined) return [];
  const index = owner.parameters.indexOf(parameter as never);
  const found: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === ownerName) {
      const argument = node.arguments[index];
      if (argument && ts.isIdentifier(parameter.name)) found.push(argument);
      if (argument && ts.isObjectLiteralExpression(argument)) {
        for (const property of argument.properties) {
          if (ts.isPropertyAssignment(property) && property.name.getText() === name) {
            found.push(property.initializer);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(owner.getSourceFile());
  return found;
}

/**
 * The values a helper's parameter or a loop variable stands for, as far as the
 * file shows. A plain constant is not followed: it is usually the name of
 * something the spec creates and then looks for.
 */
function valuesOf({ identifier }: { identifier: ts.Identifier }): ts.Expression[] {
  const name = identifier.text;
  for (let scope: ts.Node = identifier; scope.parent; scope = scope.parent) {
    const parent = scope.parent;
    if (ts.isFunctionLike(parent)) {
      const parameter = parent.parameters.find(
        (entry) =>
          (ts.isIdentifier(entry.name) && entry.name.text === name) ||
          (ts.isObjectBindingPattern(entry.name) &&
            entry.name.elements.some((element) => element.name.getText() === name)),
      );
      if (parameter) return argumentsFor({ parameter, name });
    }
    if (ts.isForOfStatement(parent) && ts.isVariableDeclarationList(parent.initializer)) {
      if (parent.initializer.declarations[0]?.name.getText() !== name) continue;
      const list = unwrap(parent.expression);
      return ts.isArrayLiteralExpression(list) ? [...list.elements] : [];
    }
  }
  return [];
}

/** What an argument looks for. Text that cannot be read from the file yields nothing. */
function copyOf({
  node: wrapped,
  follow,
  depth = 0,
}: {
  node: ts.Expression;
  /** Also through helper parameters and loops. */
  follow: boolean;
  depth?: number;
}): ExpectedCopy[] {
  const node = unwrap(wrapped);
  const line = (): number => {
    const source = node.getSourceFile();
    return source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  };
  if (ts.isStringLiteralLike(node)) return [{ text: node.text, line: line() }];
  if (ts.isRegularExpressionLiteral(node)) {
    const copy = regexCopy({ literal: node.text });
    return copy ? [{ ...copy, line: line() }] : [];
  }
  if (ts.isTemplateExpression(node)) {
    const text = node.head.text + node.templateSpans.map((span) => HOLE + span.literal.text).join("");
    return [{ text, line: line() }];
  }
  if (ts.isConditionalExpression(node)) {
    return [node.whenTrue, node.whenFalse].flatMap((branch) => copyOf({ node: branch, follow, depth }));
  }
  if (follow && ts.isIdentifier(node) && depth < 3) {
    return valuesOf({ identifier: node }).flatMap((value) =>
      copyOf({ node: value, follow, depth: depth + 1 }),
    );
  }
  return [];
}

/**
 * An assertion that the text is ABSENT (`.not.toBeVisible()`, `toHaveCount(0)`)
 * does not need the copy to exist: the spec is saying it must not show.
 */
function isAbsenceCheck({ call }: { call: ts.CallExpression }): boolean {
  let statement: ts.Node = call;
  while (statement.parent && !ts.isStatement(statement)) statement = statement.parent;
  return /\.not\.|toHaveCount\(\s*0\s*\)/.test(statement.getText());
}

/** Everything a browser test looks for by its text. */
export function extractExpectedCopy({ source }: { source: string }): ExpectedCopy[] {
  const file = ts.createSourceFile("spec.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = new Map<string, ExpectedCopy>();
  const add = ({
    call,
    node,
    follow,
    wholeButton = false,
  }: {
    call: ts.CallExpression;
    node: ts.Expression;
    follow: boolean;
    wholeButton?: boolean;
  }) => {
    if (isAbsenceCheck({ call })) return;
    for (const copy of copyOf({ node, follow })) {
      if (copy.text.trim() !== "") {
        found.set(`${copy.line}:${copy.text}`, wholeButton ? { ...copy, wholeButton } : copy);
      }
    }
  };
  const visit = (node: ts.Node): void => {
    ts.forEachChild(node, visit);
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    const method = node.expression.name.text;
    const [first, options] = node.arguments;
    if (!first) return;
    if (TEXT_CALLS.has(method)) add({ call: node, node: first, follow: false });
    if (method !== "getByRole" || !options || !ts.isObjectLiteralExpression(options)) return;
    const follow = ts.isStringLiteralLike(first) && PRODUCT_NAMED_ROLES.has(first.text);
    const wholeButton =
      ts.isStringLiteralLike(first) && first.text === "button" && /\bexact: true\b/.test(options.getText());
    for (const property of options.properties) {
      if (property.name?.getText() !== "name") continue;
      if (ts.isPropertyAssignment(property)) add({ call: node, node: property.initializer, follow, wholeButton });
      if (ts.isShorthandPropertyAssignment(property)) add({ call: node, node: property.name, follow, wholeButton });
    }
  };
  visit(file);
  return [...found.values()].toSorted((a, b) => a.line - b.line);
}

/** True when `source` is a test or script that drives a browser and looks for text in it. */
export function looksForCopyInBrowser({ source }: { source: string }): boolean {
  return (
    /from\s+["'][^"']*playwright(?:\/test)?["']|import\(["']playwright/.test(source) &&
    [...TEXT_CALLS, "getByRole"].some((call) => source.includes(`.${call}(`))
  );
}

/** What a confirmation's button says when the caller names no type. */
const BARE_VERBS: ReadonlySet<string> = new Set(
  Object.values(CONFIRM_ACTIONS).map((wording) => wording.button({})),
);

/** Whether the product still says what a spec looks for. */
export function copyExists({
  copy: { text, alternatives, wholeButton },
  haystack,
  patterns = [],
}: {
  copy: ExpectedCopy;
  haystack: string;
  patterns?: readonly RegExp[];
}): boolean {
  const exists = (needle: string): boolean => containsCopy({ haystack, needle, patterns });
  if (wholeButton && BARE_VERBS.has(text)) {
    // The button of a confirmation names the thing too ("Uninstall plugin").
    // The verb alone counts only where the product renders exactly that.
    const whole = new RegExp(
      String.raw`>\s*${text}\s*<|(?:[?{=]|(?<!\bverb):)\s*"${text}"|^${text}$`,
      "m",
    );
    return whole.test(haystack);
  }
  if (alternatives) return alternatives.some((alternative) => exists(alternative));
  if (!text.includes(HOLE)) {
    // A save bar lists a field's problem as a link without its full stop
    // (`withoutFullStop`), so the source holds the text with one.
    return exists(text) || (/^(Enter|Choose) /.test(text) && exists(`${text}.`));
  }
  if (exists(text.replaceAll(HOLE, "x"))) return true;
  return text
    .split(HOLE)
    .filter((fragment) => letters(fragment) >= MIN_FRAGMENT_LETTERS)
    .every((fragment) => containsCopy({ haystack, needle: fragment }));
}

/**
 * Source with its comments removed, so a sentence that only survives in a
 * comment ("the empty state reads ...") never counts as shipped copy.
 */
export function stripComments({ source }: { source: string }): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, " ")
    .replaceAll(/(^|\s)\/\/[^\n]*/g, "$1");
}

/** Collapse whitespace so JSX text wrapped over lines still matches a one-line spec string. */
export function normalizeCopy({ text }: { text: string }): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll(/&(apos|#39|rsquo);/g, "'")
    .replaceAll("&quot;", '"')
    .replaceAll(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replaceAll(/\s+/g, " ")
    .trim();
}

/**
 * Copy the product builds at runtime: a template literal (`Delete ${name}`) or
 * JSX text around an expression (`Add {label}`). Each becomes a regex with the
 * expression as a wildcard, so a spec looking for "Delete Maintenance" still
 * matches the source that renders it, without anyone listing it by hand.
 */
/** The fixed text between `${...}` expressions, honoring braces nested inside an expression. */
function splitTemplate({ raw }: { raw: string }): string[] {
  const parts: string[] = [];
  let current = "";
  for (let index = 0; index < raw.length; index += 1) {
    if (raw[index] === "$" && raw[index + 1] === "{") {
      let depth = 1;
      index += 2;
      while (index < raw.length && depth > 0) {
        if (raw[index] === "{") depth += 1;
        if (raw[index] === "}") depth -= 1;
        index += 1;
      }
      index -= 1;
      parts.push(current);
      current = "";
    } else {
      current += raw[index];
    }
  }
  parts.push(current);
  return parts;
}

export function dynamicCopyPatterns({ source }: { source: string }): RegExp[] {
  const patterns: RegExp[] = [];
  const toRegex = ({ parts }: { parts: string[] }): RegExp | undefined => {
    const clean = parts.map((part) => normalizeCopy({ text: part }));
    // A pattern that is mostly wildcard would match anything.
    if (clean.join("").replaceAll(/\s/g, "").length < 6) return undefined;
    // Anchor every side that has fixed text, so "Delete ${name}" matches
    // "Delete Maintenance" but not "Do not delete this".
    const first = clean[0] ?? "";
    const last = clean.at(-1) ?? "";
    // A leading wildcard ("${x} provider") matches far too much unless the fixed part is long.
    if (!first && Math.max(...clean.map((part) => part.length)) < 10) {
      return undefined;
    }
    const body = clean
      .map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`))
      .join(".{1,60}?");
    return new RegExp(`${first ? "^" : ""}${body}${last ? "$" : ""}`);
  };
  for (const match of source.matchAll(/`((?:[^`\\]|\\.)*\$\{(?:[^`\\]|\\.)*)`/g)) {
    const raw = match[1] ?? "";
    const parts = splitTemplate({ raw });
    const regex = toRegex({ parts });
    if (regex) patterns.push(regex);
  }
  for (const match of source.matchAll(/>([^<>{}]*(?:\{[^{}]*\}[^<>{}]*)+)</g)) {
    const parts = (match[1] ?? "").split(/\{[^{}]*\}/);
    const regex = toRegex({ parts });
    if (regex) patterns.push(regex);
  }
  return patterns;
}

// The haystack is the whole product (20 MB): lower-case it once, not per text.
let lowered: { haystack: string; text: string } | undefined;
function lowerCaseOf({ haystack }: { haystack: string }): string {
  if (lowered?.haystack !== haystack) lowered = { haystack, text: haystack.toLowerCase() };
  return lowered.text;
}

export function containsCopy({
  haystack,
  needle,
  patterns = [],
}: {
  haystack: string;
  needle: string;
  patterns?: readonly RegExp[];
}): boolean {
  const normalized = normalizeCopy({ text: needle });
  return (
    // Playwright matches text case-insensitively unless `exact` is set.
    lowerCaseOf({ haystack }).includes(normalized.toLowerCase()) ||
    patterns.some((pattern) => pattern.test(normalized))
  );
}

/**
 * The titles and buttons `confirmAction({ action, type })` and
 * `confirmDelete({ type })` build ("Upgrade x?", "Uninstall plugin").
 */
function confirmationCopy({ source }: { source: string }): string[] {
  return [...source.matchAll(/\bconfirm(Action|Delete)\(\{/g)].flatMap(({ index, 1: kind }) => {
    const call = source.slice(index, index + 600);
    const type = /\btype: "([^"]+)"/.exec(call)?.[1];
    if (kind === "Delete") return type ? [`Delete ${type}`] : [];
    const literal = /\baction: "(\w+)"/.exec(call)?.[1];
    // Without a literal the call picks one of the actions its file names.
    return (Object.keys(CONFIRM_ACTIONS) as ConfirmActionName[])
      .filter((action) => (literal === undefined ? source.includes(`"${action}"`) : action === literal))
      .flatMap((action) => [
        CONFIRM_ACTIONS[action].title({ name: "x" }),
        CONFIRM_ACTIONS[action].button({ type }),
      ]);
  });
}

/**
 * The headlines `ListEmptyState` / `QueryErrorState` derive from a
 * `resource="checks"` prop ("No checks yet", "Could not load the checks."). Nothing
 * writes them out in full, so they are generated from the prop for the check. The
 * same goes for what `doneText`, `requiredMessage`, `CHANGES_SAVED` and the
 * confirmation dialogs say.
 */
export function derivedResourceCopy({ source }: { source: string }): string[] {
  const lines: string[] = [];
  for (const match of source.matchAll(/\bresource(?:=|:\s*)["']([^"'{}$]+)["']/g)) {
    const resource = match[1] ?? "";
    lines.push(
      `No ${resource} yet`,
      `No ${resource} you can see`,
      loadErrorText({ thing: resourceThing({ resource }) }),
    );
  }
  lines.push(...confirmationCopy({ source }));
  if (source.includes("CHANGES_SAVED")) lines.push(CHANGES_SAVED);
  for (const [, thing = "", done = ""] of source.matchAll(/\bdoneText\(\{ thing: "([^"]+)", done: "(\w+)" \}\)/g))
    lines.push(doneText({ thing, done: done as DoneVerb }));
  for (const [, field = "", verb] of source.matchAll(/\brequiredMessage\(\{\s*field: "([^"]+)"(?:,\s*verb: "(enter|choose)")?/g))
    lines.push(requiredMessage({ field, ...(verb === "choose" ? { verb } : {}) }));
  return lines;
}
