import { describe, expect, it } from "bun:test";
import { triageTourContribution } from "./tour";

/** Every user-facing line of the triage tour (titles, promises, steps). */
function tourLines(): string[] {
  const lines: string[] = [];
  for (const chapter of triageTourContribution.chapters) {
    lines.push(String(chapter.label), String(chapter.promise));
    for (const level of chapter.levels) {
      lines.push(String(level.promise));
      for (const step of level.steps) {
        lines.push(String(step.title), String(step.text));
      }
    }
  }
  return lines;
}

/**
 * The Home tour card is on Home, so it names the things Home lists the same way
 * the Problems pages do ("problems"), never "issues".
 */
describe("triage tour wording", () => {
  it("words the things Home lists as 'problems', never 'issues'", () => {
    const offenders = tourLines().filter((line) => /\bissues?\b/i.test(line));
    expect(offenders).toEqual([]);
  });

  it("says who is handling a problem in the words of Home", () => {
    expect(tourLines()).toContain("Say that you are handling it");
  });
});
