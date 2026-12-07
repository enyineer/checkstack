import { describe, expect, it } from "bun:test";

import {
  baselineKey,
  buildBaseline,
  evaluateStory,
  formatSummary,
  isFailure,
  selectStories,
  storybookIndexSchema,
} from "./storybook-a11y.logic.ts";

describe("selectStories", () => {
  it("keeps story entries, drops docs and opted-out stories, sorts ids", () => {
    const index = storybookIndexSchema.parse({
      v: 5,
      entries: {
        "b--default": { id: "b--default", type: "story", tags: ["autodocs"] },
        "a--default": { id: "a--default", type: "story" },
        "a--docs": { id: "a--docs", type: "docs" },
        "c--skip": { id: "c--skip", type: "story", tags: ["skip-test"] },
        "c--not-test": { id: "c--not-test", type: "story", tags: ["!test"] },
      },
    });
    expect(selectStories({ index })).toEqual(["a--default", "b--default"]);
  });
});

describe("baselineKey", () => {
  it("suffixes non-light themes", () => {
    expect(baselineKey({ storyId: "x--y", theme: "light" })).toBe("x--y");
    expect(baselineKey({ storyId: "x--y", theme: "dark" })).toBe("x--y:dark");
  });
});

describe("evaluateStory", () => {
  const baseline = { stories: { "known--story": ["color-contrast"] } };

  it("passes a clean story", () => {
    expect(
      evaluateStory({ key: "a", mode: "error", violationIds: [], baseline }),
    ).toEqual({ status: "pass" });
  });

  it("fails a new violation", () => {
    const outcome = evaluateStory({
      key: "a",
      mode: "error",
      violationIds: ["label", "button-name", "label"],
      baseline,
    });
    expect(outcome).toEqual({
      status: "fail",
      newRuleIds: ["button-name", "label"],
      ruleIds: ["button-name", "label"],
    });
    expect(isFailure(outcome)).toBe(true);
  });

  it("accepts baseline violations but fails a new rule on a baselined story", () => {
    expect(
      evaluateStory({
        key: "known--story",
        mode: "error",
        violationIds: ["color-contrast"],
        baseline,
      }),
    ).toEqual({ status: "known", ruleIds: ["color-contrast"] });
    expect(
      evaluateStory({
        key: "known--story",
        mode: "error",
        violationIds: ["color-contrast", "label"],
        baseline,
      }),
    ).toMatchObject({ status: "fail", newRuleIds: ["label"] });
  });

  it("fails a baselined story that became clean (stale)", () => {
    const outcome = evaluateStory({
      key: "known--story",
      mode: "error",
      violationIds: [],
      baseline,
    });
    expect(outcome).toEqual({ status: "stale" });
    expect(isFailure(outcome)).toBe(true);
  });

  it("honours the off / todo switches", () => {
    expect(
      evaluateStory({ key: "a", mode: "off", violationIds: ["label"], baseline }),
    ).toEqual({ status: "skipped" });
    const todo = evaluateStory({
      key: "a",
      mode: "todo",
      violationIds: ["label"],
      baseline,
    });
    expect(todo).toEqual({ status: "todo", ruleIds: ["label"] });
    expect(isFailure(todo)).toBe(false);
  });

  it("reports a render error before anything else", () => {
    const outcome = evaluateStory({
      key: "a",
      mode: "off",
      violationIds: [],
      baseline,
      renderError: "storyThrewException: boom",
    });
    expect(outcome).toEqual({
      status: "render-error",
      error: "storyThrewException: boom",
    });
    expect(isFailure(outcome)).toBe(true);
  });
});

describe("buildBaseline", () => {
  it("keeps only stories with violations, sorted and de-duplicated", () => {
    const baseline = buildBaseline({
      results: [
        { key: "b", ruleIds: ["label", "color-contrast", "label"] },
        { key: "a", ruleIds: [] },
        { key: "a:dark", ruleIds: ["color-contrast"] },
      ],
    });
    expect(baseline.stories).toEqual({
      "a:dark": ["color-contrast"],
      b: ["color-contrast", "label"],
    });
    expect(Object.keys(baseline.stories)).toEqual(["a:dark", "b"]);
  });
});

describe("formatSummary", () => {
  it("lists failures and prints the totals line", () => {
    const lines = formatSummary({
      outcomes: [
        { key: "a", outcome: { status: "pass" } },
        {
          key: "b",
          outcome: { status: "fail", newRuleIds: ["label"], ruleIds: ["label"] },
        },
        { key: "c", outcome: { status: "stale" } },
        { key: "d", outcome: { status: "render-error", error: "boom" } },
      ],
    }).join("\n");
    expect(lines).toContain("✗ b: new accessibility violations: label");
    expect(lines).toContain("✗ c: no violations any more");
    expect(lines).toContain("✗ d: story failed to render: boom");
    expect(lines).toContain(
      "Stories: 4 checked, 1 clean, 0 baseline, 0 todo, 0 skipped, 1 new violations, 1 stale baseline, 1 render errors.",
    );
  });
});
