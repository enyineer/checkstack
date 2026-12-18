import type { ProcedureWithMeta } from "@checkstack/common";
import {
  brandTourContribution,
  gatesOf,
  type TourChapterDef,
  type TourContribution,
  type TourStepContribution,
} from "./tour";

function isProcedure(value: unknown): value is ProcedureWithMeta {
  if (typeof value !== "object" || value === null) return false;
  const orpc = (value as { "~orpc"?: { meta?: unknown } })["~orpc"];
  return typeof orpc?.meta === "object" && orpc.meta !== null;
}

function chapterProblem({ chapter }: { chapter: TourChapterDef }): string | undefined {
  if (typeof chapter?.id !== "string") return "it has no id";
  if (!Array.isArray(chapter.levels)) return "it has no levels list";
  if (!chapter.contributed && chapter.levels.length === 0) {
    return "it has no levels";
  }
  for (const level of chapter.levels) {
    const gates = gatesOf({ gate: level?.gate });
    if (gates.length === 0 || !gates.every((gate) => isProcedure(gate))) {
      return `level ${level?.level} has a gate that is not a contract procedure`;
    }
    if (!Array.isArray(level.steps)) return `level ${level.level} has no steps`;
    for (const step of level.steps) {
      if (typeof step?.id !== "string") return `level ${level.level} has a step without an id`;
      if (step.gate !== undefined && !isProcedure(step.gate)) {
        return `step ${step.id} has a gate that is not a contract procedure`;
      }
    }
  }
  return undefined;
}

function stepProblem({
  contribution,
}: {
  contribution: TourStepContribution;
}): string | undefined {
  if (typeof contribution?.chapter !== "string") return "it names no chapter";
  if (typeof contribution.step?.id !== "string") return "it has no step id";
  if (!isProcedure(contribution.step.gate)) {
    return "its gate is missing or not a contract procedure";
  }
  return undefined;
}

/**
 * Make a plugin's tour contribution safe to use: anything malformed (an older
 * shape, a missing gate, a step without an id) is skipped with a console
 * warning naming the plugin and chapter, never thrown. The tour is an extra on
 * top of the app, so one broken contribution must hide itself, not a page.
 */
export function sanitizeTourContribution({
  contribution,
  source,
}: {
  contribution: Partial<TourContribution> | undefined;
  /** The contributing extension or plugin, for the warning. */
  source: string;
}): TourContribution {
  const warn = (message: string): void => {
    console.warn(`[tour] ${source}: ${message}; skipped`);
  };
  if (typeof contribution !== "object" || contribution === null) {
    warn("the contribution is not an object");
    return brandTourContribution({ chapters: [], steps: [], exempt: [] });
  }
  const chapters: TourChapterDef[] = [];
  for (const chapter of contribution.chapters ?? []) {
    const problem = chapterProblem({ chapter });
    if (problem) {
      warn(`chapter ${chapter?.id ?? "(unnamed)"}: ${problem}`);
    } else {
      chapters.push(chapter);
    }
  }
  const steps: TourStepContribution[] = [];
  for (const entry of contribution.steps ?? []) {
    const problem = stepProblem({ contribution: entry });
    if (problem) {
      warn(`step ${entry?.chapter ?? "(no chapter)"}/${entry?.step?.id ?? "(no id)"}: ${problem}`);
    } else {
      steps.push(entry);
    }
  }
  return brandTourContribution({
    chapters,
    steps,
    exempt: contribution.exempt ?? [],
  });
}
