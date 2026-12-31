import {
  LOCATOR_STRATEGY_PRIORITY,
  locatorKey,
  locatorStrategies,
  type Locator,
  type Target,
} from "./locator";

/**
 * Chrome Recorder selectors are `string[][]`: each inner array is ONE way to
 * find the element (`aria/...`, `text/...`, `xpath/...`, `pierce/...`, or plain
 * CSS); multi-element inner arrays pierce nested shadow roots.
 * Reference: https://developer.chrome.com/docs/devtools/recorder/reference
 */

const TEST_ID_CSS = /^\[data-testid=(?:"([^"]+)"|'([^']+)'|([^"'\]\s]+))\]$/;
const PLACEHOLDER_CSS = /^\[placeholder="((?:[^"\\]|\\.)+)"\]$/;
const ARIA_SELECTOR = /^(.*?)(?:\[role="([^"]+)"\])?$/s;

export interface ParsedSelector {
  locator?: Locator;
  warning?: string;
}

/** The first meaningful strategy hint text of a locator (for naming and heuristics). */
export function locatorHints({ locator }: { locator: Locator }): string[] {
  return [
    locator.name,
    locator.label,
    locator.text,
    locator.testId,
    locator.placeholder,
    locator.css,
    locator.xpath,
  ].filter((v): v is string => v !== undefined);
}

function parseOne({
  selector,
  preferLabel,
}: {
  selector: string;
  preferLabel: boolean;
}): ParsedSelector {
  if (selector.startsWith("aria/")) {
    const body = selector.slice("aria/".length);
    const match = ARIA_SELECTOR.exec(body);
    const name = match?.[1] ?? body;
    const role = match?.[2];
    if (role !== undefined) {
      return name.length > 0
        ? { locator: { role, name, exact: true } }
        : { locator: { role } };
    }
    if (name.length === 0) return { warning: "Empty aria selector ignored" };
    return { locator: preferLabel ? { label: name } : { text: name } };
  }
  if (selector.startsWith("text/")) {
    const text = selector.slice("text/".length);
    return text.length > 0
      ? { locator: { text } }
      : { warning: "Empty text selector ignored" };
  }
  if (selector.startsWith("xpath/")) {
    const xpath = selector.slice("xpath/".length);
    return xpath.length > 0
      ? { locator: { xpath } }
      : { warning: "Empty xpath selector ignored" };
  }
  const css = selector.startsWith("pierce/")
    ? selector.slice("pierce/".length)
    : selector;
  if (css.length === 0) return { warning: "Empty selector ignored" };
  const placeholder = PLACEHOLDER_CSS.exec(css);
  if (placeholder) {
    return {
      locator: { placeholder: placeholder[1].replaceAll(String.raw`\"`, '"') },
    };
  }
  const testId = TEST_ID_CSS.exec(css);
  if (testId) {
    return { locator: { testId: testId[1] ?? testId[2] ?? testId[3] } };
  }
  return { locator: { css } };
}

/**
 * Parses one Recorder selector (an inner array). Multi-segment paths are
 * supported only when every segment is plain CSS (Playwright CSS pierces open
 * shadow roots, so the segments join with a descendant combinator).
 */
export function parseRecorderSelector({
  segments,
  preferLabel,
}: {
  segments: string[];
  preferLabel: boolean;
}): ParsedSelector {
  if (segments.length === 0) return { warning: "Empty selector ignored" };
  if (segments.length === 1) {
    return parseOne({ selector: segments[0], preferLabel });
  }
  const parts: string[] = [];
  for (const segment of segments) {
    const parsed = parseOne({ selector: segment, preferLabel });
    if (!parsed.locator || parsed.locator.css === undefined) {
      return {
        warning: `Selector path through nested frames/shadow roots is not supported: ${segments.join(" >> ")}`,
      };
    }
    parts.push(parsed.locator.css);
  }
  return { locator: { css: parts.join(" ") } };
}

/**
 * Turns a Recorder `selectors` array into a ranked target: the most robust
 * locator first (role+name > label > testId > placeholder > text > css >
 * xpath), every other distinct candidate kept as an ordered fallback.
 */
export function targetFromRecorderSelectors({
  selectors,
  preferLabel,
}: {
  selectors: unknown;
  preferLabel: boolean;
}): { target?: Target; warnings: string[] } {
  const warnings: string[] = [];
  const candidates: Locator[] = [];
  if (Array.isArray(selectors)) {
    for (const entry of selectors) {
      const segments = Array.isArray(entry)
        ? entry.filter((s): s is string => typeof s === "string")
        : typeof entry === "string"
          ? [entry]
          : [];
      const parsed = parseRecorderSelector({ segments, preferLabel });
      if (parsed.warning) warnings.push(parsed.warning);
      if (parsed.locator) candidates.push(parsed.locator);
    }
  }
  if (candidates.length === 0) return { warnings };

  const seen = new Set<string>();
  const unique: Locator[] = [];
  for (const candidate of candidates) {
    const key = locatorKey({ locator: candidate });
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(candidate);
    }
  }
  const ranked = unique
    .map((locator, index) => ({ locator, index }))
    .toSorted(
      (a, b) =>
        LOCATOR_STRATEGY_PRIORITY[locatorStrategies({ locator: a.locator })[0]] -
          LOCATOR_STRATEGY_PRIORITY[locatorStrategies({ locator: b.locator })[0]] ||
        a.index - b.index,
    )
    .map(({ locator }) => locator);
  const [primary, ...rest] = ranked;
  const target: Target =
    rest.length > 0 ? { ...primary, fallbacks: rest.slice(0, 8) } : primary;
  return { target, warnings };
}

/** One Recorder selector (inner array) for a locator, or `undefined` if inexpressible. */
export function recorderSelectorForLocator({
  locator,
}: {
  locator: Locator;
}): string[] | undefined {
  if (locator.role !== undefined) {
    return [
      locator.name === undefined
        ? `aria/[role="${locator.role}"]`
        : `aria/${locator.name}[role="${locator.role}"]`,
    ];
  }
  if (locator.label !== undefined) return [`aria/${locator.label}`];
  if (locator.testId !== undefined) {
    return [`[data-testid="${locator.testId}"]`];
  }
  if (locator.placeholder !== undefined) {
    return [`[placeholder="${locator.placeholder.replaceAll('"', String.raw`\"`)}"]`];
  }
  if (locator.text !== undefined) return [`text/${locator.text}`];
  if (locator.css !== undefined) return [locator.css];
  if (locator.xpath !== undefined) return [`xpath/${locator.xpath}`];
  return undefined;
}
