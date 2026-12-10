/**
 * Save-time rules for outcome TRIGGERS (create / update / propose /
 * validateDefinition / template validation, via `collectDefinitionIssues`):
 *
 *   - `target` is required on an outcome trigger and not allowed elsewhere;
 *   - `behavior` is not allowed on a plain trigger;
 *   - `first` / `all` need a state outcome that can enumerate its instances;
 *   - every dimension the target lists (include or exclude) must be one the
 *     outcome declares.
 *
 * Whether a trigger is an outcome comes from the trigger registry (compiled
 * outcomes carry an `outcome` descriptor), so the check needs no outcome
 * registry. Unknown events are reported by the trigger pass already and are
 * skipped here. Readability of the target ids (RLAC with the user's client)
 * and the 500-instance cap are evaluated elsewhere (save-time readability by
 * the router / propose path, the cap at dispatch time where it fails closed).
 */
import {
  TARGET_DIMENSIONS,
  isSubjectTarget,
  type AutomationDefinition,
  type TargetSelection,
} from "@checkstack/automation-common";

import type { TriggerRegistry } from "../trigger-registry";

export interface OutcomeTriggerIssue {
  path: Array<string | number>;
  message: string;
}

export const TRIGGER_TARGET_REQUIRED_MESSAGE =
  "An outcome trigger needs a target: pick the systems, groups, environments or teams it is about.";

export const TRIGGER_TARGET_FORBIDDEN_MESSAGE =
  "Only outcome triggers take a target. Remove target, or pick an outcome trigger.";

export const TRIGGER_SUBJECT_TARGET_MESSAGE =
  "A trigger cannot target this run's system: the trigger decides what the run is about, so there is no run yet. Remove subject and pick the systems, groups, environments or teams to watch. Use subject: true in conditions instead.";

export const TRIGGER_BEHAVIOR_FORBIDDEN_MESSAGE =
  "Only outcome triggers take a behavior. Remove behavior, or pick an outcome trigger.";

function listedDimensions(selection: TargetSelection | undefined) {
  return TARGET_DIMENSIONS.filter(
    (dimension) => (selection?.[dimension]?.length ?? 0) > 0,
  );
}

export function collectOutcomeTriggerIssues({
  definition,
  triggerRegistry,
}: {
  definition: AutomationDefinition;
  triggerRegistry: Pick<TriggerRegistry, "getTrigger">;
}): OutcomeTriggerIssue[] {
  const issues: OutcomeTriggerIssue[] = [];
  for (const [i, trigger] of definition.triggers.entries()) {
    const registered = triggerRegistry.getTrigger(trigger.event);
    if (!registered) continue;
    const outcome = registered.outcome;

    if (!outcome) {
      if (trigger.target !== undefined) {
        issues.push({
          path: ["triggers", i, "target"],
          message: TRIGGER_TARGET_FORBIDDEN_MESSAGE,
        });
      }
      if (trigger.behavior !== undefined) {
        issues.push({
          path: ["triggers", i, "behavior"],
          message: TRIGGER_BEHAVIOR_FORBIDDEN_MESSAGE,
        });
      }
      continue;
    }

    if (trigger.target === undefined) {
      issues.push({
        path: ["triggers", i, "target"],
        message: TRIGGER_TARGET_REQUIRED_MESSAGE,
      });
    } else if (isSubjectTarget(trigger.target)) {
      issues.push({
        path: ["triggers", i, "target", "subject"],
        message: TRIGGER_SUBJECT_TARGET_MESSAGE,
      });
    } else {
      const allowed = new Set(outcome.targetDimensions);
      const parts: Array<{
        selection: TargetSelection | undefined;
        base: Array<string | number>;
      }> = [
        { selection: trigger.target, base: ["triggers", i, "target"] },
        {
          selection: trigger.target.exclude,
          base: ["triggers", i, "target", "exclude"],
        },
      ];
      for (const { selection, base } of parts) {
        for (const dimension of listedDimensions(selection)) {
          if (allowed.has(dimension)) continue;
          issues.push({
            path: [...base, dimension],
            message: `This outcome cannot be targeted by ${dimension}. Use ${outcome.targetDimensions.join(", ")} instead.`,
          });
        }
      }
    }

    const behavior = trigger.behavior ?? "each";
    if (behavior !== "each") {
      if (outcome.shape !== "state") {
        issues.push({
          path: ["triggers", i, "behavior"],
          message: `Behavior ${behavior} needs an outcome that holds over time; this one is an event. Use behavior each.`,
        });
      } else if (!outcome.supportsAggregate) {
        issues.push({
          path: ["triggers", i, "behavior"],
          message: `This outcome cannot count its targeted instances, so behavior ${behavior} is not available. Use behavior each.`,
        });
      }
    }
  }
  return issues;
}
