import {
  isUsableGateSatisfied,
  planUsableGate,
  type CapabilityLevel,
  type TeamAccessAction,
} from "@checkstack/common";
import type { ProcedureWithMeta } from "@checkstack/common";
import {
  gatesOf,
  highestUsableLevel,
  stepsAtLevel,
  type TourChapterDef,
  type TourLevelVerdicts,
  type TourStepDef,
} from "@checkstack/tips-common";

/** The team-side questions a verdict may ask (answered by auth, as the user). */
export interface TeamFetchers {
  canCreate(input: {
    objectType: string;
    parentType?: string;
    parentAction?: TeamAccessAction;
    alsoAcceptCreatorOf?: string[];
  }): Promise<boolean>;
  accessibleTypes(input: {
    action: TeamAccessAction;
    objectGrantsOnly: boolean;
  }): Promise<string[]>;
}

function memoize<TInput, TOutput>(
  fetch: (input: TInput) => Promise<TOutput>,
): (input: TInput) => Promise<TOutput> {
  const cache = new Map<string, Promise<TOutput>>();
  return (input) => {
    const key = JSON.stringify(input);
    let hit = cache.get(key);
    if (!hit) {
      hit = fetch(input);
      cache.set(key, hit);
    }
    return hit;
  };
}

/** What one person can use of one chapter. */
export interface ChapterAccess {
  level: CapabilityLevel;
  /** The steps of that level the person can use (a step may carry its own gate). */
  steps: TourStepDef[];
}

/**
 * The level each chapter is usable at for ONE person, on the server, with the
 * steps they can use at that level. It runs the same `planUsableGate` decision
 * as the browser's `useUsableAccess`, so it includes team grants, creator
 * grants and system inheritance, not only the global rules. A level gate that
 * is a list is usable when any procedure in it is. Team questions are memoized
 * per call, so N chapters cost a handful of auth reads.
 */
export async function resolveChapterAccess({
  chapters,
  grantedRuleIds,
  team,
}: {
  chapters: readonly TourChapterDef[];
  grantedRuleIds: readonly string[];
  team: TeamFetchers;
}): Promise<Map<string, ChapterAccess>> {
  const canCreate = memoize(team.canCreate);
  const accessibleTypes = memoize(team.accessibleTypes);
  const verdicts = new Map<ProcedureWithMeta, Promise<boolean>>();

  const usable = ({ gate }: { gate: ProcedureWithMeta }): Promise<boolean> => {
    let hit = verdicts.get(gate);
    if (!hit) {
      hit = verdictOf({ gate });
      verdicts.set(gate, hit);
    }
    return hit;
  };
  const verdictOf = async ({
    gate,
  }: {
    gate: ProcedureWithMeta;
  }): Promise<boolean> => {
    const plan = planUsableGate({ procedure: gate });
    const globalHeld = isUsableGateSatisfied({
      plan,
      grantedRuleIds,
      team: {},
    });
    if (globalHeld || plan.team.kind === "none") return globalHeld;
    return plan.team.kind === "create"
      ? isUsableGateSatisfied({
          plan,
          grantedRuleIds,
          team: { canCreate: await canCreate(plan.team) },
        })
      : isUsableGateSatisfied({
          plan,
          grantedRuleIds,
          team: {
            accessibleTypes: await accessibleTypes({
              action: plan.team.action,
              objectGrantsOnly: plan.team.objectGrantsOnly,
            }),
          },
        });
  };

  const result = new Map<string, ChapterAccess>();
  for (const chapter of chapters) {
    const verdicts: TourLevelVerdicts = {};
    for (const level of chapter.levels) {
      let allowed = false;
      for (const gate of gatesOf({ gate: level.gate })) {
        if (await usable({ gate })) {
          allowed = true;
          break;
        }
      }
      verdicts[level.level] = allowed;
    }
    const level = highestUsableLevel({ chapter, verdicts });
    if (!level) continue;
    const steps: TourStepDef[] = [];
    for (const { step } of stepsAtLevel({ chapter, level })) {
      if (!step.gate || (await usable({ gate: step.gate }))) steps.push(step);
    }
    result.set(chapter.id, { level, steps });
  }
  return result;
}
