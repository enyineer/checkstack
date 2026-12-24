/**
 * Guard: "nobody owns this" has one wording, `NO_TEAM_LABEL` of
 * @checkstack/common ("No owning team"), and the closed "Owning team" section
 * of an editor says `owningTeamSummary`. Eight pages had five wordings.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { NO_TEAM_LABEL } from "../core/common/src/index";

const ROOT = path.resolve(import.meta.dir, "..");

/** Own words for the label: a whole string or a whole piece of JSX text. */
const OWN_WORDS =
  /(["'`>])\s*(?:no owning team|no team owns (?:it|this(?: \w+)?)|no team looks after (?:it|this(?: \w+)?)|no owner(?: team)?|no team|not owned(?: by a team)?|unowned|without an? (?:owning )?team|a team owns it|owned by (?:a|the selected) team|owning team picked)\.?\s*(["'`<])/i;

export function ownNoTeamWords({ text }: { text: string }): string[] {
  return text.split("\n").flatMap((line, index) => {
    if (/^\s*(?:\*|\/\/|\/\*)/.test(line)) return [];
    // `"unowned"` in lower case is a stored or internal value, not a label.
    const hit = OWN_WORDS.exec(line.replaceAll(/(["'`])unowned\1/g, "x"));
    return hit ? [`${index + 1}: ${hit[0]}`] : [];
  });
}

describe("one label for no owning team", () => {
  it("is the word of the glossary", () => {
    expect(NO_TEAM_LABEL).toBe("No owning team");
  });

  it("finds own wordings and leaves sentences alone", () => {
    expect(ownNoTeamWords({ text: 'summary={id ? "A team owns it" : x}' })).toHaveLength(1);
    expect(ownNoTeamWords({ text: "<Muted>No team looks after this system</Muted>" })).toHaveLength(1);
    expect(ownNoTeamWords({ text: 'empty="No owning team"' })).toHaveLength(1);
    expect(ownNoTeamWords({ text: '"No team owns these systems. Assign one."' })).toEqual([]);
  });

  it("no page writes its own", () => {
    const offenders = [...new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT })]
      .filter((file) => !/\.(?:test|stories)\.tsx?$/.test(file) && !file.includes("/generated/"))
      .filter((file) => file !== "core/common/src/glossary.ts")
      .flatMap((file) =>
        ownNoTeamWords({ text: readFileSync(path.join(ROOT, file), "utf8") }).map((at) => `${file}:${at}`),
      );
    expect(offenders).toEqual([]);
  });

  it("the closed section of every editor with a team picker says owningTeamSummary", () => {
    const offenders = [...new Glob("core/*-frontend/src/**/*.tsx").scanSync({ cwd: ROOT })]
      .filter((file) => !file.endsWith(".test.tsx"))
      .filter((file) => {
        const text = readFileSync(path.join(ROOT, file), "utf8");
        return /sectionProps\("ownership"\)/.test(text) && !text.includes("owningTeamSummary(");
      });
    expect(offenders).toEqual([]);
  });
});
