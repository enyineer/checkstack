/**
 * Pure logic for "a story shows what its name says" (`bun run storybook:test`).
 *
 * The runner opens a story, waits for its `play` function and measures the page
 * ({@link StoryFacts}, `story-state.page.ts`). This file decides what a story
 * promised and whether the page kept it:
 *
 * - every story shows some text, or says why it is blank (`parameters.rendersNothing`);
 * - the theme reaches the CSS tokens AND `useTheme()`;
 * - a story named after a state (dark, open, error, loading, disabled, success)
 *   is in that state;
 * - a status badge says a word, not the stored value;
 * - two stories of one component never look the same: one of them did not
 *   reach its state;
 * - nothing is wider than a 320px phone.
 *
 * There is no list of exceptions. Rename the story, or bring it into its state.
 */

import type { A11yTheme, StorybookIndex } from "./storybook-a11y.logic.ts";

/** What a story name can promise. */
export const STORY_STATES = ["dark", "open", "error", "loading", "disabled", "success"] as const;
export type StoryState = (typeof STORY_STATES)[number];

/** The words in a story name that promise a state. */
const STATE_WORDS: Record<StoryState, readonly string[]> = {
  dark: ["dark"],
  open: ["open", "opened", "expanded"],
  error: ["error", "errors", "failed", "failure", "failing", "invalid"],
  loading: ["loading", "running", "pending"],
  disabled: ["disabled"],
  success: ["success", "succeeded", "passed"],
};

/** The words of a story: its display name and its export (the id's last part). */
export function storyWords({ storyId, name }: { storyId: string; name: string }): string[] {
  const fromId = storyId.slice(storyId.indexOf("--") + 2);
  return [
    ...new Set(
      `${name} ${fromId}`
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean),
    ),
  ];
}

/** The states a story's name promises. */
export function promisedStates({ words }: { words: readonly string[] }): StoryState[] {
  return STORY_STATES.filter((state) => STATE_WORDS[state].some((word) => words.includes(word)));
}

/** What the page shows once the story has settled. */
export interface StoryFacts {
  /** Characters a person can read or a screen reader speaks, overlays included. */
  textLength: number;
  /** The component drew nothing at all, not even a line without words. */
  blank: boolean;
  /** The note of `parameters.rendersNothing` is on the page. */
  saysNothing: boolean;
  /** What `useTheme()` answers inside the story. */
  codeTheme: string;
  /** Themes seen on the page, judged by the color of each surface. */
  surfaces: readonly A11yTheme[];
  /** Status badges that print a stored value ("in_progress") instead of a word. */
  rawStatusWords: readonly string[];
  /** States with visible evidence: an open overlay, an alert, a spinner... */
  shown: readonly Exclude<StoryState, "dark">[];
}

/** What a story promised and does not show, as rule id and explanation. */
export interface StoryStateViolation {
  id: string;
  help: string;
}

export function storyStateViolations({
  storyId,
  name,
  theme,
  facts,
}: {
  storyId: string;
  name: string;
  /** The theme the runner picked in the toolbar. */
  theme: A11yTheme;
  facts: StoryFacts;
}): StoryStateViolation[] {
  const violations: StoryStateViolation[] = [];
  const add = (id: string, help: string) => violations.push({ id, help });

  if (facts.saysNothing) {
    if (!facts.blank) {
      add("story-not-blank", "The story carries parameters.rendersNothing but draws something");
    }
  } else if (facts.textLength === 0) {
    add(
      "story-blank",
      "A story shows some text. If the component is right to draw nothing, say why in parameters.rendersNothing",
    );
  }

  if (facts.codeTheme !== theme) {
    add("story-theme", `useTheme() says "${facts.codeTheme}" in a ${theme} page`);
  }

  if (facts.rawStatusWords.length > 0) {
    add("story-raw-status", `A status badge prints a stored value: ${facts.rawStatusWords.join(", ")}`);
  }

  const words = storyWords({ storyId, name });
  for (const state of promisedStates({ words })) {
    if (state === "dark") {
      if (!facts.surfaces.includes("dark")) {
        add("story-state-dark", 'Named after the dark theme but not dark: set parameters.themePane to "dark"');
      }
      if (words.includes("light") && !facts.surfaces.includes("light")) {
        add("story-state-light", "Promises light and dark but shows dark only: use LightAndDarkPanes");
      }
    } else if (!facts.shown.includes(state)) {
      add(
        `story-state-${state}`,
        `Named after the state "${state}" but does not show it: bring it there with a play function or an argument`,
      );
    }
  }
  return violations;
}

/** Story id to display name. */
export function storyNames({ index }: { index: StorybookIndex }): Map<string, string> {
  return new Map(Object.values(index.entries).map((entry) => [entry.id, entry.name ?? ""]));
}

/**
 * Stories of one component whose pictures are identical, as groups of ids. The
 * component is the part of the id before `--`.
 */
export function sameLookingStories({
  pictures,
}: {
  /** One hash per story, all taken in the same theme and size. */
  pictures: ReadonlyMap<string, string>;
}): string[][] {
  const groups = Map.groupBy(
    pictures.keys(),
    (storyId) => `${storyId.slice(0, storyId.indexOf("--"))} ${pictures.get(storyId)}`,
  );
  return [...groups.values()].filter((ids) => ids.length > 1).map((ids) => ids.toSorted());
}

/** The narrowest phone a story must fit (WCAG 1.4.10 Reflow). */
export const NARROW_WIDTH = 320;

/**
 * Stories still too wide for a phone, by the start of their id, with the batch
 * that owns the component. The runner fails on an entry that is not needed any more.
 */
export const NARROW_PENDING: Readonly<Record<string, string>> = {
  // DynamicForm/SecretEnvEditor.tsx: the two fields of a row do not shrink.
  "components-inputs-secretenveditor": "W1-C",
  // SettingsPageLayout.tsx, SettingsSection: `shrink-0` on the actions.
  "components-inputs-segmentedcontrol--in-section-header": "W1-F",
};

/** Pixels a page is wider than the window, with half a pixel for rounding. */
export function overflowPx({
  scrollWidth,
  windowWidth,
}: {
  scrollWidth: number;
  windowWidth: number;
}): number {
  return Math.max(0, Math.floor(scrollWidth - windowWidth));
}
