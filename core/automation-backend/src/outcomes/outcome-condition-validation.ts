/**
 * Save-time rules for outcome CONDITIONS (validateDefinition / propose /
 * template validation, via `collectDefinitionIssues`), for every outcome
 * condition anywhere in a definition (top level, nested and / or / not, and
 * every condition in the action tree):
 *
 *   - the outcome id is registered and has a condition (a state outcome with
 *     a condition label that can list a target's instances);
 *   - every dimension the target lists (include or exclude) is one the
 *     outcome declares and one a plugin provides;
 *   - `for` only when the outcome knows since when it holds (`heldSince`),
 *     and only as seconds / minutes / hours;
 *   - `config` is valid for the outcome's params schema (strict, after
 *     migration, like trigger config).
 *
 * Each problem is one issue with a path and a fix, all reported at once.
 * Target readability (RLAC with the user's client) is not checked here; at
 * run time members the run-as principal cannot read are left out.
 */
import { extractErrorMessage } from "@checkstack/common";
import {
  TARGET_DIMENSIONS,
  isSubjectTarget,
  type AutomationDefinition,
  type TargetSelection,
} from "@checkstack/automation-common";
import { z } from "zod";
import {
  collectOutcomeConditions,
  conditionOutcomeOf,
  type OutcomeConditionDeps,
} from "./outcome-conditions";
import { dimensionProblem } from "./target-resolver";

export interface OutcomeConditionIssue {
  path: Array<string | number>;
  message: string;
}

export const OUTCOME_CONDITIONS_UNAVAILABLE_MESSAGE =
  "Outcome conditions cannot be checked here because no outcomes are registered. Remove this condition, or use a state, numeric or expression condition instead.";

function listedDimensions(selection: TargetSelection | undefined) {
  return TARGET_DIMENSIONS.filter(
    (dimension) => (selection?.[dimension]?.length ?? 0) > 0,
  );
}

export async function collectOutcomeConditionIssues({
  definition,
  outcomes,
}: {
  definition: Pick<AutomationDefinition, "conditions" | "actions">;
  /** Registries; absent = every outcome condition is reported unavailable. */
  outcomes: OutcomeConditionDeps | undefined;
}): Promise<OutcomeConditionIssue[]> {
  const issues: OutcomeConditionIssue[] = [];
  for (const { body, path } of collectOutcomeConditions(definition)) {
    if (!outcomes) {
      issues.push({ path, message: OUTCOME_CONDITIONS_UNAVAILABLE_MESSAGE });
      continue;
    }
    const usable = conditionOutcomeOf({ outcomes: outcomes.outcomes, outcomeId: body.id });
    if ("problem" in usable) {
      issues.push({ path: [...path, "id"], message: usable.problem });
      continue;
    }
    const { outcome, label } = usable;
    if (!outcome.instancesFor) {
      issues.push({
        path: [...path, "id"],
        message: `"${label}" cannot be used as a condition: its plugin does not list the instances of a target. Pick another outcome.`,
      });
    }

    for (const [selection, base] of [
      [body.target, [...path, "target"]],
      [body.target.exclude, [...path, "target", "exclude"]],
    ] as const) {
      for (const dimension of listedDimensions(selection)) {
        const problem = dimensionProblem({
          dimension,
          allowedDimensions: outcome.targetDimensions,
          providers: outcomes.targets,
          outcomeLabel: label,
        });
        if (problem) issues.push({ path: [...base, dimension], message: problem });
      }
    }

    if (isSubjectTarget(body.target)) {
      // "This run's system" resolves to systems, so the outcome must accept
      // the systems dimension (and a systems provider must exist).
      const problem = dimensionProblem({
        dimension: "systems",
        allowedDimensions: outcome.targetDimensions,
        providers: outcomes.targets,
        outcomeLabel: label,
      });
      if (problem) {
        issues.push({
          path: [...path, "target", "subject"],
          message: `This run's system cannot be used here: ${problem}`,
        });
      }
    } else if (body.ifNoSubject !== undefined) {
      issues.push({
        path: [...path, "ifNoSubject"],
        message:
          "ifNoSubject only applies to a condition on this run's system (target subject: true). Remove ifNoSubject, or set target to subject: true.",
      });
    }

    if (body.for !== undefined) {
      if (!outcome.heldSince) {
        issues.push({
          path: [...path, "for"],
          message: `"${label}" does not know since when it holds, so it cannot take "for". Remove "for", or add a "for" to the trigger instead.`,
        });
      } else if ("template" in body.for) {
        issues.push({
          path: [...path, "for"],
          message: `The "for" of an outcome condition must be seconds, minutes or hours, not a template.`,
        });
      }
    }

    if (outcome.params) {
      try {
        await outcome.params.parseStrictAssumingV1(body.config ?? {});
      } catch (error) {
        if (error instanceof z.ZodError) {
          for (const issue of error.issues) {
            issues.push({
              path: [...path, "config", ...issue.path.map((p) => (typeof p === "number" ? p : String(p)))],
              message: issue.message,
            });
          }
        } else {
          issues.push({
            path: [...path, "config"],
            message: `The parameters of "${label}" are invalid: ${extractErrorMessage(error)}`,
          });
        }
      }
    } else if (body.config !== undefined && Object.keys(body.config).length > 0) {
      issues.push({
        path: [...path, "config"],
        message: `"${label}" takes no parameters. Remove config.`,
      });
    }
  }
  return issues;
}
