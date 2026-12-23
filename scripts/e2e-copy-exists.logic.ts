/**
 * Pure helpers for the e2e copy guard: pull the text an e2e spec LOOKS FOR out
 * of its source, and decide whether the product still contains it.
 */

import { CHANGES_SAVED, doneText, loadErrorText, requiredMessage, resourceThing, type DoneVerb } from "../core/common/src/glossary";

export interface ExpectedCopy {
  /** The literal text the spec looks for, with escapes resolved. */
  text: string;
  /** 1-based line in the spec. */
  line: number;
}

/**
 * Locator calls whose first string argument is user-visible copy. Regex
 * literals (`/New secret/i`) are deliberately NOT matched: they are tolerant
 * by design and cannot be checked as a plain substring.
 */
const COPY_CALLS = [
  /\bgetByText\(\s*/g,
  /\bgetByLabel\(\s*/g,
  /\bgetByPlaceholder\(\s*/g,
  /\bgetByTitle\(\s*/g,
  /\bgetByAltText\(\s*/g,
  /\btoContainText\(\s*/g,
  /\btoHaveText\(\s*/g,
  /\bgetByRole\(\s*["'][a-z]+["']\s*,\s*\{[^{}]*?\bname:\s*/g,
];

/** Read one JS string literal starting at `start`; undefined when there is none or it interpolates. */
function readLiteral({
  source,
  start,
}: {
  source: string;
  start: number;
}): string | undefined {
  const quote = source[start];
  if (quote !== '"' && quote !== "'" && quote !== "`") return undefined;
  let out = "";
  for (let index = start + 1; index < source.length; index++) {
    const char = source[index];
    if (char === "\\") {
      const next = source[index + 1];
      if (next === "n") out += "\n";
      else if (next === "u") {
        out += String.fromCodePoint(
          Number.parseInt(source.slice(index + 2, index + 6), 16),
        );
        index += 4;
      } else out += next ?? "";
      index++;
      continue;
    }
    if (quote === "`" && char === "$" && source[index + 1] === "{") return undefined;
    if (char === quote) {
      // `"a" + b` or `"a".concat` is a fragment, not the whole text.
      const after = source.slice(index + 1).match(/^\s*(\+|\.)/);
      return after ? undefined : out;
    }
    out += char;
  }
  return undefined;
}

/**
 * An assertion that the text is ABSENT (`.not.toBeVisible()`, `toHaveCount(0)`)
 * does not need the copy to exist: the spec is saying it must not show.
 */
function isAbsenceCheck({ source, start }: { source: string; start: number }): boolean {
  const statementStart = Math.max(
    source.lastIndexOf(";", start),
    source.lastIndexOf("\n\n", start),
  );
  const before = source.slice(Math.max(statementStart, 0), start);
  const nextEnd = source.indexOf(";", start);
  const after = source.slice(start, nextEnd === -1 ? start + 400 : Math.min(nextEnd, start + 400));
  return /\.not\./.test(before) || /toHaveCount\(\s*0\s*\)|\.not\./.test(after);
}

export function extractExpectedCopy({
  source,
}: {
  source: string;
}): ExpectedCopy[] {
  const found = new Map<string, ExpectedCopy>();
  for (const pattern of COPY_CALLS) {
    for (const match of source.matchAll(pattern)) {
      const start = (match.index ?? 0) + match[0].length;
      const text = readLiteral({ source, start });
      if (text === undefined || text.trim() === "") continue;
      if (isAbsenceCheck({ source, start })) continue;
      const line = source.slice(0, start).split("\n").length;
      found.set(`${line}:${text}`, { text, line });
    }
  }
  return [...found.values()].toSorted((a, b) => a.line - b.line);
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
    haystack.toLowerCase().includes(normalized.toLowerCase()) ||
    patterns.some((pattern) => pattern.test(normalized))
  );
}

/**
 * The headlines `ListEmptyState` / `QueryErrorState` derive from a
 * `resource="checks"` prop ("No checks yet", "Could not load the checks."). Nothing
 * writes them out in full, so they are generated from the prop for the check. The
 * same goes for what `doneText`, `requiredMessage` and `CHANGES_SAVED` say.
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
  if (source.includes("CHANGES_SAVED")) lines.push(CHANGES_SAVED);
  for (const [, thing = "", done = ""] of source.matchAll(/\bdoneText\(\{ thing: "([^"]+)", done: "(\w+)" \}\)/g))
    lines.push(doneText({ thing, done: done as DoneVerb }));
  for (const [, field = "", verb] of source.matchAll(/\brequiredMessage\(\{\s*field: "([^"]+)"(?:,\s*verb: "(enter|choose)")?/g))
    lines.push(requiredMessage({ field, ...(verb === "choose" ? { verb } : {}) }));
  return lines;
}
