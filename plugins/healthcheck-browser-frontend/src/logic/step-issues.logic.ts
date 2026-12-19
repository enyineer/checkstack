import {
  browserStepSchema,
  envReferencesIn,
  validateStepReferences,
  stepOutputs,
  type BrowserStep,
} from "@checkstack/healthcheck-browser-common";
import type { StepVariableGroup } from "@checkstack/ui";
import type { FieldIssue } from "@checkstack/frontend-api";

/**
 * Problems of a steps list, per step index: the host's validation issues
 * (server or form checks), the shared cross-step rules, and each step's own
 * schema. Shown on the step's card so the user sees which card is wrong.
 */

function dotted({ path }: { path: ReadonlyArray<string | number> }): string {
  return path.length === 0 ? "" : `${path.join(".")}: `;
}

/**
 * Problems only the editor can see, as field issues (paths start with the step
 * index): references to later or unknown steps, and `${{ env.NAME }}` uses
 * that are not bound to a secret. They are reported to the form (`reportIssues`),
 * which blocks Save until they are fixed, and shown on the step's card.
 */
export function clientIssues({
  steps,
  secretEnv,
}: {
  steps: readonly BrowserStep[];
  secretEnv: Readonly<Record<string, string>>;
}): FieldIssue[] {
  const found: FieldIssue[] = [];
  for (const issue of validateStepReferences({ steps })) {
    found.push({ path: [issue.stepIndex, ...issue.path], message: issue.message });
  }
  for (const [index, step] of steps.entries()) {
    for (const name of envReferencesIn({ text: JSON.stringify(step) })) {
      if (secretEnv[name] === undefined) {
        found.push({
          path: [index],
          message: `Uses \${{ env.${name} }}, which is not bound to a secret. Bind it in "Secrets used by the steps".`,
        });
      }
    }
  }
  return found;
}

/** Messages per step index. */
export function issuesByStep({
  steps,
  issues,
  secretEnv,
}: {
  steps: readonly BrowserStep[];
  issues: readonly FieldIssue[];
  secretEnv: Readonly<Record<string, string>>;
}): Map<number, string[]> {
  const map = new Map<number, string[]>();
  const add = (index: number, message: string) => {
    const list = map.get(index) ?? [];
    if (!list.includes(message)) list.push(message);
    map.set(index, list);
  };
  for (const issue of [...issues, ...clientIssues({ steps, secretEnv })]) {
    const [first, ...rest] = issue.path;
    if (typeof first === "number") add(first, `${dotted({ path: rest })}${issue.message}`);
  }
  for (const [index, step] of steps.entries()) {
    const parsed = browserStepSchema.safeParse(step);
    if (!parsed.success) {
      for (const problem of parsed.error.issues) {
        const path = problem.path.filter((part): part is string | number => typeof part !== "symbol");
        add(index, `${dotted({ path })}${problem.message}`);
      }
    }
  }
  return map;
}

/** The variables each earlier step exposes (for `${{ steps.<id>.<name> }}` completion). */
export function variableGroupsBefore({
  steps,
  index,
  titleOf,
}: {
  steps: readonly BrowserStep[];
  index: number;
  titleOf: (step: BrowserStep) => string;
}): StepVariableGroup[] {
  return steps
    .slice(0, index)
    .map((step) => ({ step, outputs: stepOutputs({ step }) }))
    .filter(({ outputs }) => outputs.length > 0)
    .map(({ step, outputs }) => ({
      stepId: step.id,
      title: titleOf(step),
      variables: outputs.map((name) => ({ name })),
    }));
}

/** Count of steps carrying a problem. */
export function stepsWithProblems({ issues }: { issues: ReadonlyMap<number, string[]> }): number {
  return [...issues.values()].filter((messages) => messages.length > 0).length;
}

/** The template that reads a step's saved value: `${{ steps.read_total.value }}`. */
export function stepReference({ stepId, variable }: { stepId: string; variable: string }): string {
  return `\${{ steps.${stepId}.${variable} }}`;
}
