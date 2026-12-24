import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { uiTextsIn } from "./ui-text.logic";

/**
 * On-call speaks about alerts and steps. "Page" is the thing on the screen, so
 * nobody has to guess whether "Resolve page" closes a website or an alert, and
 * an alert is sent to another tool, not "mirrored". Names in code (procedures,
 * events, routes) stay as they are.
 */

const ROOT = path.join(import.meta.dir, "..");
const SOURCES = [
  "core/oncall-*/src/**/*.{ts,tsx}",
  "plugins/oncall-*/src/**/*.{ts,tsx}",
];
const NOT_READ = /\.(test|it|stories)\.|\/fixtures\//;

/** Texts another area owns, with the reason they are not read here. */
const OWNED_ELSEWHERE: Readonly<Record<string, string>> = {
  "core/oncall-backend/src/paging-service.ts": "notification texts",
  "core/oncall-backend/src/triage-source.ts": "Home texts",
  "core/oncall-common/src/tour.ts": "the welcome tour",
};

const OLD_WORDS: ReadonlyArray<{ pattern: RegExp; use: string }> = [
  { pattern: /\b(?:page|pages|paged|paging|pager)\b/i, use: "on-call alert" },
  { pattern: /\bmirror(?:s|ed|ing)?\b/i, use: "send to / read from another tool" },
  { pattern: /\b(?:escalation )?levels?\b/i, use: "step" },
];

/** "Status page" and a page of results are pages. */
const FINE = /status pages?|page size|next page|\bcursor\b/i;

function oldWordsIn({ text }: { text: string }): string[] {
  if (FINE.test(text)) return [];
  return OLD_WORDS.filter(({ pattern }) => pattern.test(text)).map(
    ({ use }) => use,
  );
}

describe("on-call wording (X-12)", () => {
  test("finds the old words, and nothing else", () => {
    expect(oldWordsIn({ text: "Page on-call" })).toEqual(["on-call alert"]);
    expect(oldWordsIn({ text: "Level 2 of 3" })).toEqual(["step"]);
    expect(oldWordsIn({ text: "Mirror pages to a tool" })).toHaveLength(2);
    expect(oldWordsIn({ text: "Alert the people on call" })).toEqual([]);
    expect(oldWordsIn({ text: "Shown on status pages" })).toEqual([]);
  });

  test("on-call texts say alert, step and send", () => {
    const found: string[] = [];
    for (const pattern of SOURCES) {
      for (const file of new Glob(pattern).scanSync(ROOT)) {
        if (NOT_READ.test(file) || file in OWNED_ELSEWHERE) continue;
        const source = readFileSync(path.join(ROOT, file), "utf8");
        for (const { text, line } of uiTextsIn({ file, source })) {
          for (const use of oldWordsIn({ text })) {
            found.push(`${file}:${line} "${text}": use ${use}`);
          }
        }
      }
    }
    expect(found).toEqual([]);
  });
});

/**
 * A long name must wrap or be cut, not push its card off a phone. `flex-1 truncate`
 * needs `min-w-0`, and a one-column grid needs `grid-cols-1`: without them the
 * column is as wide as the name (GH-9). The pixels are checked in
 * `core/e2e/tests/oncall-phone.spec.ts`.
 */
describe("long names stay inside their card (GH-9)", () => {
  test("the people of a layer and a step are not cut to a few letters", () => {
    const cut = [
      "core/oncall-frontend/src/components/LayerEditor.tsx",
      "core/oncall-frontend/src/pages/PolicyEditorPage.tsx",
    ].filter((file) => readFileSync(path.join(ROOT, file), "utf8").includes("truncate"));
    expect(cut).toEqual([]);
  });

  test("every on-call row and grid may shrink", () => {
    const found: string[] = [];
    for (const file of new Glob("core/oncall-frontend/src/**/*.tsx").scanSync(ROOT)) {
      if (NOT_READ.test(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      for (const [, classes = ""] of source.matchAll(/className="([^"]*)"/g)) {
        const list = classes.split(/\s+/);
        const rigid =
          list.includes("flex-1") && list.includes("truncate") && !list.includes("min-w-0");
        const wideGrid =
          list.includes("grid") && !list.some((name) => name.startsWith("grid-cols-"));
        if (rigid || wideGrid) found.push(`${file}: ${classes}`);
      }
    }
    expect(found).toEqual([]);
  });
});
