import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

import {
  overflowPx,
  promisedStates,
  sameLookingStories,
  storyStateViolations,
  storyWords,
  type StoryFacts,
} from "./story-state.logic.ts";

const facts: StoryFacts = {
  textLength: 12,
  blank: false,
  saysNothing: false,
  codeTheme: "light",
  surfaces: ["light"],
  rawStatusWords: [],
  shown: [],
};

function ids({
  storyId,
  name = "",
  theme = "light",
  ...seen
}: { storyId: string; name?: string; theme?: "light" | "dark" } & Partial<StoryFacts>): string[] {
  return storyStateViolations({ storyId, name, theme, facts: { ...facts, codeTheme: theme, ...seen } }).map(
    (violation) => violation.id,
  );
}

describe("what a story name promises", () => {
  it("reads whole words from the display name and the export", () => {
    const words = storyWords({ storyId: "a-b--save-footer-part-failed", name: "Save footer after a failed part" });
    expect(promisedStates({ words })).toEqual(["error"]);
    expect(promisedStates({ words: storyWords({ storyId: "a--open-by-default", name: "" }) })).toEqual(["open"]);
  });

  it("does not take a part of a word, nor the component's own name, for a promise", () => {
    expect(promisedStates({ words: storyWords({ storyId: "a--reopened-invalidated", name: "" }) })).toEqual([]);
    expect(promisedStates({ words: storyWords({ storyId: "forms-formerror--default", name: "Default" }) })).toEqual([]);
  });
});

describe("storyStateViolations", () => {
  it("fails a blank story, unless it says why and really is blank", () => {
    expect(ids({ storyId: "a--public", textLength: 0, blank: true })).toEqual(["story-blank"]);
    expect(ids({ storyId: "a--public", textLength: 0, blank: true, saysNothing: true })).toEqual([]);
    expect(ids({ storyId: "a--public", saysNothing: true })).toEqual(["story-not-blank"]);
  });

  it("fails when the picked theme does not reach useTheme()", () => {
    expect(ids({ storyId: "a--json", theme: "dark", codeTheme: "light", surfaces: ["dark"] })).toEqual(["story-theme"]);
  });

  it("wants a dark story dark, also in the light run", () => {
    expect(ids({ storyId: "a--dark-theme" })).toEqual(["story-state-dark"]);
    expect(ids({ storyId: "a--dark-theme", surfaces: ["dark"] })).toEqual([]);
  });

  it("wants both themes side by side, also in the dark run", () => {
    const both = { storyId: "a--light-and-dark", theme: "dark" } as const;
    expect(ids({ ...both, surfaces: ["dark", "dark"] })).toEqual(["story-state-light"]);
    expect(ids({ ...both, surfaces: ["light", "dark"] })).toEqual([]);
  });

  it("wants evidence for every other state", () => {
    expect(ids({ storyId: "a--test-failure" })).toEqual(["story-state-error"]);
    expect(ids({ storyId: "a--test-failure", shown: ["error"] })).toEqual([]);
    expect(ids({ storyId: "a--test-running" })).toEqual(["story-state-loading"]);
    expect(ids({ storyId: "a--expanded" })).toEqual(["story-state-open"]);
    expect(ids({ storyId: "a--disabled" })).toEqual(["story-state-disabled"]);
    expect(ids({ storyId: "a--shell-success" })).toEqual(["story-state-success"]);
  });

  it("fails a status badge that prints a stored value", () => {
    expect(ids({ storyId: "a--updates", rawStatusWords: ["monitoring"] })).toEqual(["story-raw-status"]);
  });
});

describe("sameLookingStories", () => {
  it("groups identical pictures of one component, not of two", () => {
    const pictures = new Map([
      ["a--one", "x"],
      ["a--two", "x"],
      ["a--three", "y"],
      ["b--one", "x"],
    ]);
    expect(sameLookingStories({ pictures })).toEqual([["a--one", "a--two"]]);
  });
});

describe("overflowPx", () => {
  it("counts whole pixels beyond the window", () => {
    expect(overflowPx({ scrollWidth: 352, windowWidth: 320 })).toBe(32);
    expect(overflowPx({ scrollWidth: 320.4, windowWidth: 320 })).toBe(0);
    expect(overflowPx({ scrollWidth: 300, windowWidth: 320 })).toBe(0);
  });
});

describe("guard: the story runner sees every story file", () => {
  // The checks above run on the built Storybook. A story file outside its
  // globs is never built, so none of them would see it.
  it("every *.stories.tsx in the repo is in .storybook/main.ts", () => {
    const uiRoot = path.resolve(import.meta.dirname, "..");
    const repoRoot = path.resolve(uiRoot, "../..");
    const main = readFileSync(path.join(uiRoot, ".storybook/main.ts"), "utf8");
    const globs = [...main.matchAll(/"(\.\.\/[^"]*\.stories\.[^"]*)"/g)].map(
      ([, glob = ""]) =>
        new Glob(
          path.relative(repoRoot, path.resolve(uiRoot, ".storybook", glob)).replace("@(ts|tsx)", "{ts,tsx}"),
        ),
    );
    expect(globs.length).toBeGreaterThan(0);

    const files = [...new Glob("{core,plugins}/*/{src,stories}/**/*.stories.*").scanSync({ cwd: repoRoot })];
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => !globs.some((glob) => glob.match(file)))).toEqual([]);
  });

  it("no story puts a theme class on an element: a light class in a dark page changes nothing", () => {
    const repoRoot = path.resolve(import.meta.dirname, "../../..");
    const offenders = [...new Glob("{core,plugins}/*/stories/**/*.tsx").scanSync({ cwd: repoRoot })].filter((file) =>
      /className=(?:"|\{`)(?:[^"`]*\s)?(?:light|dark|\$\{theme\})(?=[\s"`])/.test(
        readFileSync(path.join(repoRoot, file), "utf8"),
      ),
    );
    expect(offenders).toEqual([]);
  });
});
