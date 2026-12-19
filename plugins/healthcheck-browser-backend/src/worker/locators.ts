import type { Locator as PwLocator, Page } from "playwright-core";

/**
 * Maps the engine-neutral locator of the step model onto Playwright, resolves a
 * target through its ordered fallback chain, and proposes alternatives when
 * nothing matches.
 *
 * The shapes below mirror `Locator` / `Target` of
 * `@checkstack/healthcheck-browser-common`. They are re-declared (not imported)
 * because the sandboxed worker imports no workspace package.
 */

export interface LocatorSpec {
  role?: string;
  name?: string;
  exact?: boolean;
  label?: string;
  text?: string;
  testId?: string;
  placeholder?: string;
  css?: string;
  xpath?: string;
  nth?: number;
  hasText?: string;
}

export interface TargetSpec extends LocatorSpec {
  fallbacks?: LocatorSpec[];
}

type RoleOptions = NonNullable<Parameters<Page["getByRole"]>[1]>;
type Role = Parameters<Page["getByRole"]>[0];

/** The Playwright locator for one engine-neutral locator. */
export function toPlaywrightLocator({
  page,
  spec,
}: {
  page: Page;
  spec: LocatorSpec;
}): PwLocator {
  let locator: PwLocator;
  const exact = spec.exact;
  if (spec.role !== undefined) {
    const options: RoleOptions = {};
    if (spec.name !== undefined) options.name = spec.name;
    if (exact !== undefined) options.exact = exact;
    // The step model keeps the role as free text; Playwright rejects an
    // unknown role with a clear message the step reports.
    locator = page.getByRole(spec.role as Role, options);
  } else if (spec.label !== undefined) {
    locator = page.getByLabel(spec.label, { exact });
  } else if (spec.testId !== undefined) {
    locator = page.getByTestId(spec.testId);
  } else if (spec.placeholder !== undefined) {
    locator = page.getByPlaceholder(spec.placeholder, { exact });
  } else if (spec.text !== undefined) {
    locator = page.getByText(spec.text, { exact });
  } else if (spec.css !== undefined) {
    locator = page.locator(`css=${spec.css}`);
  } else if (spec.xpath === undefined) {
    throw new Error("The locator names no way to find an element.");
  } else {
    locator = page.locator(`xpath=${spec.xpath}`);
  }
  if (spec.hasText !== undefined) {
    locator = locator.filter({ hasText: spec.hasText });
  }
  if (spec.nth !== undefined) {
    locator = spec.nth === -1 ? locator.last() : locator.nth(spec.nth);
  }
  return locator;
}

/** The candidates of a target in priority order: the primary, then each fallback. */
export function candidatesOf({ target }: { target: TargetSpec }): LocatorSpec[] {
  const { fallbacks, ...primary } = target;
  return [primary, ...(fallbacks ?? [])];
}

export interface ResolvedTarget {
  locator: PwLocator;
  /** Index into the candidates that matched (0 is the primary). */
  usedIndex: number;
  matchCount: number;
}

const POLL_MS = 120;

function sleep({ ms }: { ms: number }): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wait until a candidate of the target matches at least one element, trying the
 * primary first. A fallback is only taken after the primary had a fair chance
 * (a quarter of the time, at most 1.5 s) so a slow page does not push every run
 * onto the fallback. Returns `undefined` when nothing matched in time.
 */
export async function resolveTarget({
  page,
  target,
  timeoutMs,
}: {
  page: Page;
  target: TargetSpec;
  timeoutMs: number;
}): Promise<ResolvedTarget | undefined> {
  const candidates = candidatesOf({ target }).map((spec) =>
    toPlaywrightLocator({ page, spec }),
  );
  const started = performance.now();
  const primaryGraceMs = Math.min(1500, timeoutMs / 4);
  for (;;) {
    const elapsed = performance.now() - started;
    const upTo = elapsed >= primaryGraceMs ? candidates.length : 1;
    for (let index = 0; index < upTo; index += 1) {
      const locator = candidates[index]!;
      let matchCount = 0;
      try {
        matchCount = await locator.count();
      } catch {
        // A locator that cannot be evaluated here (a closed page) counts as no match.
      }
      if (matchCount > 0) return { locator, usedIndex: index, matchCount };
    }
    if (elapsed >= timeoutMs) return undefined;
    await sleep({ ms: POLL_MS });
  }
}

/** The text a locator is looking for, for fuzzy matching against the page. */
export function wantedText({ spec }: { spec: LocatorSpec }): string | undefined {
  return (
    spec.name ??
    spec.label ??
    spec.text ??
    spec.placeholder ??
    spec.hasText ??
    spec.testId
  );
}

function editDistance({ a, b }: { a: string; b: string }): number {
  if (a.length > 200 || b.length > 200) return Math.max(a.length, b.length);
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length]!;
}

/** Similarity of two strings in [0, 1] (token overlap blended with edit distance). */
export function similarity({ a, b }: { a: string; b: string }): number {
  const left = a.toLowerCase().trim();
  const right = b.toLowerCase().trim();
  if (left.length === 0 || right.length === 0) return 0;
  if (left === right) return 1;
  if (left.includes(right) || right.includes(left)) {
    return (
      0.75 +
      0.2 * (Math.min(left.length, right.length) / Math.max(left.length, right.length))
    );
  }
  const leftTokens = new Set(left.split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const rightTokens = new Set(right.split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  let shared = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1;
  const tokenScore =
    leftTokens.size + rightTokens.size === 0
      ? 0
      : (2 * shared) / (leftTokens.size + rightTokens.size);
  return Math.max(
    tokenScore * 0.7,
    1 - editDistance({ a: left, b: right }) / Math.max(left.length, right.length),
  );
}

export interface AriaNode {
  role: string;
  name: string;
}

const ARIA_LINE = /^\s*- ([a-z]+)(?: "((?:[^"\\]|\\.)*)")?/;

/** Roles worth proposing (things a person clicks, types into or reads). */
const PROPOSABLE_ROLES = new Set([
  "button",
  "link",
  "textbox",
  "checkbox",
  "radio",
  "combobox",
  "searchbox",
  "switch",
  "tab",
  "menuitem",
  "option",
  "heading",
  "listitem",
  "cell",
  "img",
]);

/** The named nodes of a Playwright aria snapshot (YAML-like text). */
export function parseAriaSnapshot({ snapshot }: { snapshot: string }): AriaNode[] {
  const nodes: AriaNode[] = [];
  for (const line of snapshot.split("\n")) {
    const match = ARIA_LINE.exec(line);
    if (!match) continue;
    const role = match[1]!;
    const name = (match[2] ?? "").replaceAll(/\\(.)/g, "$1");
    if (name.length > 0 && PROPOSABLE_ROLES.has(role)) nodes.push({ role, name });
  }
  return nodes;
}

export interface Suggestion {
  role: string;
  name: string;
  exact: boolean;
}

/** Up to `limit` alternative locators for a target that matched nothing. */
export function suggestAlternatives({
  nodes,
  target,
  limit = 3,
}: {
  nodes: readonly AriaNode[];
  target: TargetSpec;
  limit?: number;
}): Suggestion[] {
  const wanted = candidatesOf({ target })
    .map((spec) => ({ spec, text: wantedText({ spec }) }))
    .filter(
      (entry): entry is { spec: LocatorSpec; text: string } =>
        entry.text !== undefined,
    );
  if (wanted.length === 0) return [];
  const wantedRole = target.role;
  const scored = nodes.map((node) => {
    let best = 0;
    for (const { text } of wanted) {
      best = Math.max(best, similarity({ a: node.name, b: text }));
    }
    if (wantedRole !== undefined && node.role === wantedRole) best += 0.1;
    return { node, score: best };
  });
  const seen = new Set<string>();
  const suggestions: Suggestion[] = [];
  for (const { node, score } of scored.toSorted((a, b) => b.score - a.score)) {
    if (score < 0.45) break;
    const key = `${node.role}\u0000${node.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push({ role: node.role, name: node.name, exact: true });
    if (suggestions.length >= limit) break;
  }
  return suggestions;
}
