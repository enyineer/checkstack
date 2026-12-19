/**
 * Pure logic for the Storybook story runner (`bun run storybook:test`): which
 * stories to visit, how a story's axe result is judged, and the summary that
 * is printed.
 *
 * The runner renders every story of the STATIC Storybook build in Chromium
 * (a story that throws fails: render smoke test) and checks it with axe-core
 * against WCAG 2.x A/AA, once per theme. Every story is checked and every
 * violation fails: there is no baseline and no per-story opt-out. Fix the
 * component (or the story's misuse of it), never the check.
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

/** Story ids to visit, in a stable order. Docs entries are skipped. */
export function selectStories({ index }: { index: StorybookIndex }): string[] {
  return Object.values(index.entries)
    .filter((entry) => entry.type === "story")
    .map((entry) => entry.id)
    .toSorted();
}

/** Result key: the story id, suffixed with the theme for non-light runs. */
export function storyKey({
  storyId,
  theme,
}: {
  storyId: string;
  theme: A11yTheme;
}): string {
  return theme === "light" ? storyId : `${storyId}:${theme}`;
}

export type StoryOutcome =
  | { status: "pass" }
  | { status: "fail"; ruleIds: string[] }
  | { status: "render-error"; error: string };

/** Judge one story's run: any violation or render error fails it. */
export function evaluateStory({
  violationIds,
  renderError,
}: {
  violationIds: readonly string[];
  renderError?: string;
}): StoryOutcome {
  if (renderError !== undefined) {
    return { status: "render-error", error: renderError };
  }
  const ruleIds = [...new Set(violationIds)].toSorted();
  return ruleIds.length === 0 ? { status: "pass" } : { status: "fail", ruleIds };
}

export function isFailure(outcome: StoryOutcome): boolean {
  return outcome.status !== "pass";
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
    if (outcome.status === "render-error") {
      lines.push(`✗ ${key}: story failed to render: ${outcome.error}`);
    } else if (outcome.status === "fail") {
      lines.push(`✗ ${key}: accessibility violations: ${outcome.ruleIds.join(", ")}`);
    }
  }
  if (lines.length > 0) lines.push("");
  lines.push(
    `Stories: ${outcomes.length} checked, ${count("pass")} clean, ${count("fail")} with violations, ${count("render-error")} render errors.`,
  );
  return lines;
}

/** One `FormRow` as measured in the page: the row box and its control cell. */
export interface MeasuredFormRow {
  rowTop: number;
  controlTop: number;
}

/** The rule id reported when rows side by side do not share control lines. */
export const FORM_ALIGNMENT_RULE_ID = "form-grid-alignment";

const ALIGNMENT_TOLERANCE_PX = 0.5;

/**
 * Rows of one `FormGrid` that sit side by side (same row top) must put their
 * controls on the same line: that is what the subgrid guarantees, and what a
 * hand-built two-column row loses when a label or hint differs. Returns the
 * rule id once per grid that breaks it.
 */
export function formAlignmentViolations({
  grids,
}: {
  grids: ReadonlyArray<readonly MeasuredFormRow[]>;
}): string[] {
  const broken = grids.some((rows) =>
    rows.some((row) =>
      rows.some(
        (other) =>
          Math.abs(row.rowTop - other.rowTop) <= ALIGNMENT_TOLERANCE_PX &&
          Math.abs(row.controlTop - other.controlTop) > ALIGNMENT_TOLERANCE_PX,
      ),
    ),
  );
  return broken ? [FORM_ALIGNMENT_RULE_ID] : [];
}
