/**
 * Nav-column guard (settings mode): every `<aside` / `<nav` element in the
 * frontend packages must say what it is, so a new persistent navigation
 * column cannot appear untracked.
 *
 * - `data-nav-column="<name>"`: a persistent side navigation (the app or
 *   settings-mode sidebar, an editor's section index, a page-level index).
 *   The Playwright nav-depth spec (`core/e2e/tests/nav-depth.spec.ts`) counts
 *   the visible ones and allows at most two per page.
 * - `data-nav-ok="<reason>"`: not a column (breadcrumbs, a tool panel, inline
 *   links, the list INSIDE a tagged column).
 */

export interface UntaggedNavElement {
  tag: "aside" | "nav";
  /** 1-based line of the opening tag. */
  line: number;
}

const OPENING = /<(aside|nav)(?=[\s>])/g;
const TAGGED = /\bdata-nav-(?:column|ok)\b/;

/**
 * The attribute text of the element opening at `from` (just after the tag
 * name): up to the first `>` outside braces, strings and `//` comments.
 */
function attributesFrom({
  source,
  from,
}: {
  source: string;
  from: number;
}): string {
  let depth = 0;
  let quote: string | undefined;
  for (let index = from; index < source.length; index++) {
    const char = source[index];
    if (quote !== undefined) {
      if (char === "\\") index++;
      else if (char === quote) quote = undefined;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    if (char === "{") depth++;
    else if (char === "}") depth--;
    else if (depth === 0 && char === "/" && source[index + 1] === "/") {
      // A JSX line comment between attributes: skip to the end of the line.
      const newline = source.indexOf("\n", index);
      if (newline === -1) break;
      index = newline;
    } else if (depth === 0 && char === ">") {
      return source.slice(from, index);
    }
  }
  return source.slice(from);
}

/** A mention in a `//` or block-comment line (or in backticks) is not an element. */
function isInComment({
  source,
  index,
}: {
  source: string;
  index: number;
}): boolean {
  const lineStart = source.lastIndexOf("\n", index) + 1;
  const before = source.slice(lineStart, index);
  return /^\s*(?:\*|\/\/|\/\*)/.test(before) || before.endsWith("`");
}

/** Every `<aside` / `<nav` in `source` without a `data-nav-*` marker. */
export function findUntaggedNavElements({
  source,
}: {
  source: string;
}): UntaggedNavElement[] {
  const found: UntaggedNavElement[] = [];
  for (const match of source.matchAll(OPENING)) {
    const start = match.index ?? 0;
    if (isInComment({ source, index: start })) continue;
    const attributes = attributesFrom({
      source,
      from: start + match[0].length,
    });
    if (TAGGED.test(attributes)) continue;
    found.push({
      tag: match[1] as "aside" | "nav",
      line: source.slice(0, start).split("\n").length,
    });
  }
  return found;
}
