import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { planUsableGate } from "../core/common/src/usable-gate.ts";
import {
  gatesOf,
  resolveContributedChapters,
  type TourChapterDef,
  type TourContribution,
} from "../core/tips-common/src/tour.ts";
import { tipsTourContribution } from "../core/tips-common/src/first-steps.ts";
import { stepsAtLevel } from "../core/tips-common/src/tour-logic.ts";
import { resolveChapterAccess } from "../core/tips-backend/src/chapter-access.ts";

async function loadChapters(): Promise<TourChapterDef[]> {
  const contributions: TourContribution[] = [tipsTourContribution];
  for await (const file of new Glob("core/*-common/src/tour.ts").scan({
    cwd: `${import.meta.dir}/..`,
  })) {
    const mod = (await import(`../${file}`)) as Record<string, unknown>;
    for (const value of Object.values(mod)) {
      const candidate = value as Partial<TourContribution> | undefined;
      if (Array.isArray(candidate?.chapters)) {
        contributions.push(candidate as TourContribution);
      }
    }
  }
  return resolveContributedChapters({
    chapters: contributions.flatMap((c) => c.chapters),
    steps: contributions.flatMap((c) => c.steps),
  });
}

/** Every rule any gate of any chapter or step may ask for: a global admin holds them all. */
function allRules(chapters: readonly TourChapterDef[]): string[] {
  const rules = new Set<string>();
  const add = (gate: Parameters<typeof planUsableGate>[0]["procedure"]) => {
    for (const rule of planUsableGate({ procedure: gate }).globalRules) {
      rules.add(`${rule.pluginId}.${rule.id}`);
    }
  };
  for (const chapter of chapters) {
    for (const level of chapter.levels) {
      for (const gate of gatesOf({ gate: level.gate })) add(gate);
      for (const step of level.steps) if (step.gate) add(step.gate);
    }
  }
  return [...rules];
}

describe("a global admin gets the full tour", () => {
  it("lands on the highest level of every chapter, with every step", async () => {
    const chapters = await loadChapters();
    expect(chapters.length).toBeGreaterThanOrEqual(19);
    const access = await resolveChapterAccess({
      chapters,
      grantedRuleIds: allRules(chapters),
      team: { canCreate: async () => false, accessibleTypes: async () => [] },
    });
    for (const chapter of chapters) {
      const top = chapter.levels.at(-1);
      const entry = access.get(chapter.id);
      expect(entry?.level, chapter.id).toBe(top?.level);
      expect(
        entry?.steps.map((step) => step.id),
        chapter.id,
      ).toEqual(
        stepsAtLevel({ chapter, level: top!.level }).map(({ step }) => step.id),
      );
    }
  });

  it("every higher level keeps the lower levels' steps (cumulative)", async () => {
    for (const chapter of await loadChapters()) {
      let previous: string[] = [];
      for (const level of chapter.levels) {
        const ids = stepsAtLevel({ chapter, level: level.level }).map(
          ({ step }) => step.id,
        );
        for (const id of previous) expect(ids, `${chapter.id}/${level.level}`).toContain(id);
        previous = ids;
      }
    }
  });
});
