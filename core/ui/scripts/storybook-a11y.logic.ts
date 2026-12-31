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
 *
 * A second pass opens every story on an emulated phone and measures every
 * control: at least 44 by 44 px for a finger.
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
      lines.push(`✗ ${key}: violations: ${outcome.ruleIds.join(", ")}`);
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

/** The rule id reported when a control is too small for a finger. */
export const TOUCH_TARGET_RULE_ID = "touch-target";

/** WCAG 2.5.5: the smallest side of a control where the pointer is a finger. */
export const TOUCH_TARGET_PX = 44;

/** The phone the touch pass emulates: `pointer: coarse` matches in it. */
export const TOUCH_VIEWPORT = { width: 390, height: 844 } as const;

/** One interactive element as measured in the touch pass. */
export interface MeasuredControl {
  /** "button Close", "switch Email": how the report names it. */
  name: string;
  width: number;
  height: number;
  /** The height of the control's own box, without its label. */
  boxHeight: number;
  /**
   * A finger 22px beside the center still lands on this control. True for a
   * small control with an invisible hit area around it, false when nothing is
   * there or when a neighbor lies on top.
   */
  reachable: boolean;
  /**
   * A bordered or filled button around small text (12px or less). Its box must
   * stay compact: the kit's `touchTargetSmall` and `touchTargetTiny`.
   */
  smallText: boolean;
}

/** The tallest visible box around small text on a phone. */
export const SMALL_BOX_MAX_PX = 40;

/** Buttons whose small box was blown up to finger size around one line of small text. */
export function stretchedBoxes({
  controls,
}: {
  controls: readonly MeasuredControl[];
}): MeasuredControl[] {
  return controls.filter((control) => control.smallText && control.boxHeight > SMALL_BOX_MAX_PX);
}

/**
 * Stories whose controls are still too small, by story id prefix, with who
 * brings them up to size. The list only shrinks: an entry whose stories are all
 * clean fails the run, so nobody forgets to take it out.
 */
export const TOUCH_PENDING: Readonly<Record<string, string>> = {};

/** The controls of a story a finger cannot hit reliably. */
export function smallTouchTargets({
  controls,
}: {
  controls: readonly MeasuredControl[];
}): MeasuredControl[] {
  // Half a pixel for fractional layout.
  const least = TOUCH_TARGET_PX - 0.5;
  return controls.filter(
    (control) => !control.reachable && (control.width < least || control.height < least),
  );
}

/** The pending entry a story falls under, if any. */
export function touchPendingEntry({
  storyId,
  pending = TOUCH_PENDING,
}: {
  storyId: string;
  pending?: Readonly<Record<string, string>>;
}): string | undefined {
  return Object.keys(pending).find((prefix) => storyId.startsWith(prefix));
}

/** Pending entries none of whose stories still has a small control. */
export function stalePendingEntries({
  checked,
  tooSmall,
  pending = TOUCH_PENDING,
}: {
  /** Every story id the touch pass visited. */
  checked: readonly string[];
  /** The visited story ids with a small control. */
  tooSmall: readonly string[];
  pending?: Readonly<Record<string, string>>;
}): string[] {
  return Object.keys(pending).filter(
    (prefix) =>
      checked.some((id) => id.startsWith(prefix)) && !tooSmall.some((id) => id.startsWith(prefix)),
  );
}

/**
 * One part of the stories for `--shard=<part>/<parts>`: every story is in
 * exactly one part. Dealt out in turn, so the slow stories of one component
 * spread over the parts.
 */
export function shardOf<T>({
  items,
  shard,
}: {
  items: readonly T[];
  shard: string | undefined;
}): T[] {
  if (shard === undefined) return [...items];
  const [part, parts] = shard.split("/").map(Number);
  if (
    part === undefined ||
    parts === undefined ||
    !Number.isInteger(part) ||
    !Number.isInteger(parts) ||
    part < 1 ||
    part > parts
  ) {
    throw new Error(`Invalid --shard=${shard}: use <part>/<parts>, for example 1/4.`);
  }
  return items.filter((_, index) => index % parts === part - 1);
}
