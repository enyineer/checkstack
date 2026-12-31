import { describe, expect, it, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  smallTouchTargets,
  stretchedBoxes,
  stalePendingEntries,
  touchPendingEntry,
  evaluateStory,
  FORM_ALIGNMENT_RULE_ID,
  formAlignmentViolations,
  formatSummary,
  isFailure,
  selectStories,
  shardOf,
  storybookIndexSchema,
  storyKey,
} from "./storybook-a11y.logic.ts";

describe("selectStories", () => {
  it("keeps every story entry (tags cannot opt out), drops docs, sorts ids", () => {
    const index = storybookIndexSchema.parse({
      v: 5,
      entries: {
        "b--default": { id: "b--default", type: "story", tags: ["autodocs"] },
        "a--default": { id: "a--default", type: "story" },
        "a--docs": { id: "a--docs", type: "docs" },
        "c--skip": { id: "c--skip", type: "story", tags: ["skip-test"] },
      },
    });
    expect(selectStories({ index })).toEqual(["a--default", "b--default", "c--skip"]);
  });
});

describe("storyKey", () => {
  it("suffixes non-light themes", () => {
    expect(storyKey({ storyId: "x--y", theme: "light" })).toBe("x--y");
    expect(storyKey({ storyId: "x--y", theme: "dark" })).toBe("x--y:dark");
  });
});

describe("evaluateStory", () => {
  it("passes a clean story", () => {
    expect(evaluateStory({ violationIds: [] })).toEqual({ status: "pass" });
  });

  it("fails any violation, sorted and de-duplicated", () => {
    const outcome = evaluateStory({ violationIds: ["label", "button-name", "label"] });
    expect(outcome).toEqual({ status: "fail", ruleIds: ["button-name", "label"] });
    expect(isFailure(outcome)).toBe(true);
  });

  it("reports a render error before anything else", () => {
    const outcome = evaluateStory({
      violationIds: ["label"],
      renderError: "storyThrewException: boom",
    });
    expect(outcome).toEqual({ status: "render-error", error: "storyThrewException: boom" });
    expect(isFailure(outcome)).toBe(true);
  });
});

describe("formatSummary", () => {
  it("lists failures and prints the totals line", () => {
    const lines = formatSummary({
      outcomes: [
        { key: "a", outcome: { status: "pass" } },
        { key: "b", outcome: { status: "fail", ruleIds: ["label"] } },
        { key: "d", outcome: { status: "render-error", error: "boom" } },
      ],
    }).join("\n");
    expect(lines).toContain("✗ b: violations: label");
    expect(lines).toContain("✗ d: story failed to render: boom");
    expect(lines).toContain("Stories: 3 checked, 1 clean, 1 with violations, 1 render errors.");
  });
});

describe("guard: no a11y opt-out in stories", () => {
  // The runner has no baseline and no per-story switch; a story parameter that
  // turns the a11y addon's check off or to "todo" would still silence the
  // addon panel, so it is not allowed either.
  it("no story or preview sets a11y test to off / todo", () => {
    const root = path.resolve(import.meta.dirname, "../../..");
    const offenders: string[] = [];
    const packages = ["core", "plugins"].flatMap((group) =>
      readdirSync(path.join(root, group)).map((name) => path.join(group, name)),
    );
    for (const pkg of packages) {
      for (const dir of ["stories", "src", ".storybook"]) {
        const base = path.join(root, pkg, dir);
        let files: string[] = [];
        try {
          files = readdirSync(base, { recursive: true }).map(String);
        } catch {
          continue;
        }
        for (const file of files) {
          if (!/\.(stories\.tsx|tsx?)$/.test(file) || file.includes("node_modules")) continue;
          const source = readFileSync(path.join(base, file), "utf8");
          if (/a11y\s*:\s*\{[^}]*test\s*:\s*["'](?:off|todo)["']/.test(source)) {
            offenders.push(path.join(pkg, dir, file));
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("formAlignmentViolations", () => {
  test("passes when rows side by side share the control line", () => {
    expect(
      formAlignmentViolations({
        grids: [
          [
            { rowTop: 0, controlTop: 26 },
            { rowTop: 0, controlTop: 26 },
          ],
          [
            { rowTop: 100, controlTop: 126 },
            { rowTop: 100, controlTop: 126 },
          ],
        ],
      }),
    ).toEqual([]);
  });

  test("fails when a label or hint pushes one control lower", () => {
    expect(
      formAlignmentViolations({
        grids: [
          [
            { rowTop: 0, controlTop: 39 },
            { rowTop: 0, controlTop: 26 },
          ],
        ],
      }),
    ).toEqual([FORM_ALIGNMENT_RULE_ID]);
  });

  test("rows in different row groups may differ", () => {
    expect(
      formAlignmentViolations({
        grids: [
          [
            { rowTop: 0, controlTop: 26 },
            { rowTop: 100, controlTop: 139 },
          ],
        ],
      }),
    ).toEqual([]);
  });
});

describe("touch pass", () => {
  const control = { name: "button Close", width: 44, height: 44, boxHeight: 44, reachable: false, smallText: false };

  it("fails a control under 44px on either side", () => {
    expect(smallTouchTargets({ controls: [control] })).toEqual([]);
    expect(smallTouchTargets({ controls: [{ ...control, width: 28 }] })).toHaveLength(1);
    expect(smallTouchTargets({ controls: [{ ...control, height: 20, width: 300 }] })).toHaveLength(1);
  });

  it("reports a box blown up around small text, not a compact or a normal one", () => {
    const small = { ...control, smallText: true };
    expect(stretchedBoxes({ controls: [small] })).toEqual([small]);
    expect(stretchedBoxes({ controls: [control, { ...small, boxHeight: 32 }] })).toEqual([]);
  });

  it("accepts a small control with a reachable area around it", () => {
    expect(smallTouchTargets({ controls: [{ ...control, width: 36, height: 20, reachable: true }] })).toEqual([]);
  });

  it("tolerates a fraction of a pixel", () => {
    expect(smallTouchTargets({ controls: [{ ...control, height: 43.6 }] })).toEqual([]);
  });

  it("matches a story to its pending entry by prefix, and names entries that are done", () => {
    const pending = { "components-a": "W1-X", "components-b": "W1-Y" };
    expect(touchPendingEntry({ storyId: "components-a--one", pending })).toBe("components-a");
    expect(touchPendingEntry({ storyId: "components-c--one", pending })).toBeUndefined();
    const checked = ["components-a--one", "components-b--one"];
    expect(stalePendingEntries({ checked, tooSmall: ["components-a--one"], pending })).toEqual(["components-b"]);
    // A filtered run that never opened the stories says nothing about them.
    expect(stalePendingEntries({ checked: [], tooSmall: [], pending })).toEqual([]);
  });
});

describe("shardOf", () => {
  const items = Array.from({ length: 10 }, (_, index) => `story-${index}`);

  it("puts every story in exactly one part", () => {
    const parts = [1, 2, 3, 4].map((part) => shardOf({ items, shard: `${part}/4` }));
    expect(parts.flat().toSorted()).toEqual(items);
    expect(parts.map((part) => part.length)).toEqual([3, 3, 2, 2]);
  });

  it("runs everything without a shard and rejects a wrong one", () => {
    expect(shardOf({ items, shard: undefined })).toEqual(items);
    for (const shard of ["0/4", "5/4", "1", "a/b", "1.5/4"]) {
      expect(() => shardOf({ items, shard })).toThrow("Invalid --shard");
    }
  });
});
