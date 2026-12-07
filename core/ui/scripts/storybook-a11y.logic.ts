/**
 * Pure logic for the Storybook story runner (`bun run storybook:test`): which
 * stories to visit, how an axe result compares with the checked-in baseline,
 * and the summary that is printed.
 *
 * The runner renders every story of the STATIC Storybook build in Chromium
 * (a story that throws fails: render smoke test) and checks it with axe-core
 * against WCAG 2.x A/AA, once per theme. Stories that already had violations
 * when the guard was introduced are listed in `.storybook/a11y-baseline.json`
 * with the rule ids they violate; anything new fails, and a listed story that
 * became clean fails until it is removed, so the baseline only shrinks.
 */

import { z } from "zod";

/** The subset of Storybook's `index.json` the runner needs. */
export const storybookIndexSchema = z.object({
  entries: z.record(
    z.string(),
    z.object({
      id: z.string(),
      type: z.string(),
      title: z.string().optional(),
      name: z.string().optional(),
      tags: z.array(z.string()).optional(),
    }),
  ),
});

export type StorybookIndex = z.infer<typeof storybookIndexSchema>;

export const a11yBaselineSchema = z.object({
  $comment: z.string().optional(),
  /** Baseline key (see `baselineKey`) -> axe rule ids it is allowed to violate. */
  stories: z.record(z.string(), z.array(z.string())),
});

export type A11yBaseline = z.infer<typeof a11yBaselineSchema>;

export const A11Y_THEMES = ["light", "dark"] as const;
export type A11yTheme = (typeof A11Y_THEMES)[number];

/** WCAG 2.x A / AA rule tags axe runs. */
export const AXE_WCAG_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
];

/** Tags that opt a story out of the runner (Storybook's own convention). */
const SKIP_TAGS = new Set(["skip-test", "!test"]);

/** Story ids to visit, in a stable order. Docs entries are skipped. */
export function selectStories({ index }: { index: StorybookIndex }): string[] {
  return Object.values(index.entries)
    .filter(
      (entry) =>
        entry.type === "story" &&
        !(entry.tags ?? []).some((tag) => SKIP_TAGS.has(tag)),
    )
    .map((entry) => entry.id)
    .toSorted();
}

/** Baseline key: the story id, suffixed with the theme for non-light runs. */
export function baselineKey({
  storyId,
  theme,
}: {
  storyId: string;
  theme: A11yTheme;
}): string {
  return theme === "light" ? storyId : `${storyId}:${theme}`;
}

export type A11yMode = "off" | "todo" | "error";

export type StoryOutcome =
  | { status: "pass" }
  | { status: "skipped" }
  | { status: "known"; ruleIds: string[] }
  | { status: "todo"; ruleIds: string[] }
  | { status: "fail"; newRuleIds: string[]; ruleIds: string[] }
  | { status: "stale" }
  | { status: "render-error"; error: string };

/** Compare one story's axe result with the baseline. */
export function evaluateStory({
  key,
  mode,
  violationIds,
  baseline,
  renderError,
}: {
  key: string;
  mode: A11yMode;
  violationIds: readonly string[];
  baseline: A11yBaseline;
  renderError?: string;
}): StoryOutcome {
  if (renderError !== undefined) {
    return { status: "render-error", error: renderError };
  }
  if (mode === "off") return { status: "skipped" };
  const ruleIds = [...new Set(violationIds)].toSorted();
  const known = baseline.stories[key];
  if (ruleIds.length === 0) {
    return known ? { status: "stale" } : { status: "pass" };
  }
  if (mode === "todo") return { status: "todo", ruleIds };
  const newRuleIds = ruleIds.filter((id) => !known?.includes(id));
  if (newRuleIds.length === 0) return { status: "known", ruleIds };
  return { status: "fail", newRuleIds, ruleIds };
}

export function isFailure(outcome: StoryOutcome): boolean {
  return (
    outcome.status === "fail" ||
    outcome.status === "stale" ||
    outcome.status === "render-error"
  );
}

/** Build a baseline document from the current violations (for `--update-baseline`). */
export function buildBaseline({
  results,
}: {
  results: ReadonlyArray<{ key: string; ruleIds: readonly string[] }>;
}): A11yBaseline {
  const stories: Record<string, string[]> = {};
  for (const { key, ruleIds } of [...results].toSorted((a, b) =>
    a.key.localeCompare(b.key),
  )) {
    if (ruleIds.length > 0) stories[key] = [...new Set(ruleIds)].toSorted();
  }
  return {
    $comment:
      "Stories (key = story id, ':dark' suffix for the dark theme) with axe violations that predate the Storybook a11y guard, and the rule ids they may still violate. Only remove entries; regenerate with `bun run storybook:test -- --update-baseline`.",
    stories,
  };
}

export function formatSummary({
  outcomes,
}: {
  outcomes: ReadonlyArray<{ key: string; outcome: StoryOutcome }>;
}): string[] {
  const lines: string[] = [];
  const count = (status: StoryOutcome["status"]) =>
    outcomes.filter(({ outcome }) => outcome.status === status).length;

  for (const { key, outcome } of outcomes) {
    switch (outcome.status) {
      case "render-error": {
        lines.push(`✗ ${key}: story failed to render: ${outcome.error}`);
        break;
      }
      case "fail": {
        lines.push(
          `✗ ${key}: new accessibility violations: ${outcome.newRuleIds.join(", ")}`,
        );
        break;
      }
      case "stale": {
        lines.push(
          `✗ ${key}: no violations any more - remove it from core/ui/.storybook/a11y-baseline.json`,
        );
        break;
      }
      default: {
        break;
      }
    }
  }
  if (lines.length > 0) lines.push("");
  lines.push(
    `Stories: ${outcomes.length} checked, ${count("pass")} clean, ${count("known")} baseline, ${count("todo")} todo, ${count("skipped")} skipped, ${count("fail")} new violations, ${count("stale")} stale baseline, ${count("render-error")} render errors.`,
  );
  return lines;
}
