import {
  ELEMENT_MATCHERS,
  MATCHER_EXPECTS,
  applyExpectText,
  isPageMatcher,
  printExpect,
  type CheckStep,
  type ExpectSyntaxError,
  type Matcher,
} from "@checkstack/healthcheck-browser-common";

/**
 * Two views of ONE check step: the form and a single line of Playwright
 * `expect` text. The text is parsed (never run) by the shared parser, so the
 * views stay in sync both ways. A text the parser rejects keeps the last good
 * step and reports the error with its line and column.
 */

export const MATCHER_LABELS: Record<Matcher, string> = {
  toBeVisible: "is visible",
  toBeHidden: "is hidden",
  toBeEnabled: "is enabled",
  toBeDisabled: "is disabled",
  toBeChecked: "is checked",
  toHaveText: "has the text",
  toContainText: "contains the text",
  toHaveValue: "has the value",
  toHaveCount: "appears this many times",
  toHaveURL: "page URL is",
  toHaveTitle: "page title is",
};

export const MATCHER_GROUPS: ReadonlyArray<{ label: string; matchers: readonly Matcher[] }> = [
  { label: "Element", matchers: ELEMENT_MATCHERS },
  { label: "Page", matchers: ["toHaveURL", "toHaveTitle"] },
];

/** The text view of a check step, or the reason it cannot be written as text. */
export function textOfStep({ step }: { step: CheckStep }): { text: string } | { unprintable: string } {
  const printed = printExpect({ step });
  return printed.ok ? { text: printed.text } : { unprintable: printed.reason };
}

export type TextEdit =
  | { ok: true; step: CheckStep }
  | { ok: false; error: ExpectSyntaxError };

/** Apply edited text to the step (metadata and fallbacks are kept by the parser). */
export function applyText({ step, text }: { step: CheckStep; text: string }): TextEdit {
  return applyExpectText({ step, text });
}

/** "Line 1, column 14: message" for the inline error. */
export function describeSyntaxError({ error }: { error: ExpectSyntaxError }): string {
  return `Column ${error.column}: ${error.message}`;
}

/**
 * Change the matcher in the form. The target, expected value and `not` are
 * adjusted to what the new matcher takes, so the step stays valid.
 */
export function changeMatcher({
  step,
  matcher,
}: {
  step: CheckStep;
  matcher: Matcher;
}): CheckStep {
  const next: CheckStep = { ...step, matcher };
  const expects = MATCHER_EXPECTS[matcher];
  if (isPageMatcher(matcher)) delete next.target;
  else if (!next.target) next.target = { role: "heading" };
  if (expects === "none") delete next.expected;
  else if (expects === "count") {
    next.expected = typeof step.expected === "number" ? step.expected : 1;
  } else if (typeof step.expected === "number" || step.expected === undefined) {
    next.expected = "";
  }
  return next;
}

/** What kind of expected value the matcher wants. */
export function expectedKind({ matcher }: { matcher: Matcher }): "none" | "text" | "count" | "textOrRegex" {
  return MATCHER_EXPECTS[matcher];
}

/** Whether an expected value is currently a pattern. */
export function isPattern({ step }: { step: CheckStep }): boolean {
  return typeof step.expected === "object" && step.expected !== null;
}

/** Sentence for the matcher dropdown value, e.g. "is visible". */
export function matcherLabel({ matcher }: { matcher: Matcher }): string {
  return MATCHER_LABELS[matcher];
}

