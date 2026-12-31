/**
 * Pure logic for the count-plural guard: a count interpolation (`{n}`, `${n}`)
 * must never be followed by an unconditional plural noun. The UI used to print
 * "1 runs", "Delete 1 systems", "1 spans", "1 records"; every count noun now
 * goes through `countLabel({ count, singular, plural? })` from
 * `@checkstack/common`, which picks the singular form for exactly one.
 *
 * The scan is deliberately narrow so it can run with no allowlist: it flags a
 * `{...}` / `${...}` interpolation whose expression mentions a count word
 * (`total`, `count`, `length`, `size`, ...) immediately followed by a plural
 * noun. A count that is provably always >= 2 still uses the helper.
 */

/** Words that end in "s" but are not plural nouns. */
const NOT_PLURAL: ReadonlySet<string> = new Set([
  "is",
  "was",
  "has",
  "as",
  "this",
  "its",
  "across",
  "less",
  "plus",
  "minus",
  "unless",
  "otherwise",
  "always",
  "yes",
  "us",
  "satisfies",
  // A unit, not a noun: "312 ms".
  "ms",
  "exceeds",
]);

/**
 * Words inside an interpolation that mark it as a count. The expression is
 * split on non-letters AND camelCase, so `data.summary.spanCount` yields
 * `span`, `Count`, and `chatAccount` yields `chat`, `Account` (not `count`).
 */
const COUNT_WORDS: ReadonlySet<string> = new Set([
  "total",
  "totals",
  "count",
  "counts",
  "length",
  "size",
  "sizes",
  "amount",
  "tally",
  "ids",
]);

/** Number formatters: their argument is a count, so the call marks one too. */
const COUNT_FORMATTER = /\bformat(?:Number|Count)\s*\(/;

/** The camelCase-aware lower-case words of an interpolation expression. */
export function countWords({ expression }: { expression: string }): string[] {
  return expression
    .split(/[^A-Za-z0-9]+/)
    .flatMap((part) => part.split(/(?=[A-Z])/))
    .map((word) => word.toLowerCase())
    .filter((word) => word.length > 0);
}

/** True when the interpolation expression looks like it renders a count. */
export function isCountExpression({ expression }: { expression: string }): boolean {
  if (COUNT_FORMATTER.test(expression)) return true;
  return countWords({ expression }).some((word) => COUNT_WORDS.has(word));
}

/**
 * `{EXPR} noun` and `${EXPR} noun` on one line, capturing EXPR and the noun.
 * The noun is lower-case, so a camelCase prop name (`onStatuses`) or a proper
 * noun (`Postgres`) does not count as a plural noun.
 */
const INTERPOLATION = /\{([^{}]*)\}[ \t]+([a-z][a-z]*s)\b/g;

/** One flagged site: the interpolation and the plural noun that follows it. */
export interface CountPluralHit {
  expression: string;
  noun: string;
}

/**
 * Every count interpolation in `source` immediately followed by an
 * unconditional plural noun.
 */
export function findCountPlurals({ source }: { source: string }): CountPluralHit[] {
  const hits: CountPluralHit[] = [];
  for (const match of source.matchAll(INTERPOLATION)) {
    const expression = match[1] ?? "";
    const noun = match[2] ?? "";
    // JSDoc inline tags (`{@link sliceCount} slices`) are not UI text.
    if (expression.includes("@")) continue;
    if (!isCountExpression({ expression })) continue;
    if (NOT_PLURAL.has(noun.toLowerCase())) continue;
    hits.push({ expression, noun });
  }
  return hits;
}
