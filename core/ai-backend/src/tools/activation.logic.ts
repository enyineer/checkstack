import { FindToolsOutputSchema } from "@checkstack/ai-common";
import { prepareFinalAnswerStep } from "../step-budget.logic";
import { FIND_TOOLS_TOOL_NAME } from "./find-tools";

/**
 * Tool activation for the interactive and headless agent loops.
 *
 * Only core tools are offered initially. A non-core tool becomes active when the
 * agent discovers it through `ai.findTools` or has already used it, and stays
 * active for the rest of the conversation / run. The pure functions here derive
 * that set from the loop's step history, so it is identical on every pod and
 * unit-testable without a model.
 */

/** The slice of an AI SDK step this module reads. */
export interface ActivationStep {
  toolResults?: ReadonlyArray<{ toolName: string; output?: unknown }>;
}

/**
 * Tool names the agent activated during `steps`: every tool `ai.findTools`
 * returned, plus every other tool that produced a result (it was callable, so it
 * stays callable). Order-stable and de-duplicated.
 */
export function extractActivatedToolNames({
  steps,
}: {
  steps: ReadonlyArray<ActivationStep>;
}): string[] {
  const names = new Set<string>();
  for (const step of steps) {
    for (const result of step.toolResults ?? []) {
      if (result.toolName === FIND_TOOLS_TOOL_NAME) {
        const parsed = FindToolsOutputSchema.safeParse(result.output);
        if (parsed.success) {
          for (const found of parsed.data.tools) names.add(found.name);
        }
      } else {
        names.add(result.toolName);
      }
    }
  }
  return [...names];
}

/**
 * The tool names to offer on the next step: the core tools, everything already
 * activated (persisted from earlier turns), and everything activated so far this
 * turn - restricted to tools that actually exist for this principal.
 */
export function computeActiveToolNames({
  coreNames,
  persistedNames,
  steps,
  availableNames,
}: {
  coreNames: readonly string[];
  persistedNames: readonly string[];
  steps: ReadonlyArray<ActivationStep>;
  availableNames: ReadonlySet<string>;
}): string[] {
  const active = new Set<string>([
    ...coreNames,
    ...persistedNames,
    ...extractActivatedToolNames({ steps }),
  ]);
  return [...active].filter((name) => availableNames.has(name));
}

/**
 * The names to persist on the conversation after a turn: the previously
 * persisted set plus everything activated this turn, limited to non-core tools
 * (core tools are always offered, so storing them is noise).
 */
export function mergeActivatedToolNames({
  coreNames,
  persistedNames,
  steps,
  availableNames,
}: {
  coreNames: readonly string[];
  persistedNames: readonly string[];
  steps: ReadonlyArray<ActivationStep>;
  availableNames: ReadonlySet<string>;
}): string[] {
  const core = new Set(coreNames);
  const merged = new Set<string>([
    ...persistedNames,
    ...extractActivatedToolNames({ steps }),
  ]);
  return [...merged].filter(
    (name) => availableNames.has(name) && !core.has(name),
  );
}

/**
 * Build the AI SDK `prepareStep` for an agent loop: restrict the offered tools
 * to the active set on every step, and on the final step remove all tools so the
 * turn always ends with an answer (see `prepareFinalAnswerStep`).
 */
export function createActivationPrepareStep({
  maxSteps,
  persistentGuidance,
  coreNames,
  persistedNames,
  availableNames,
}: {
  maxSteps: number;
  persistentGuidance?: string;
  coreNames: readonly string[];
  persistedNames: readonly string[];
  availableNames: ReadonlySet<string>;
}): (args: {
  stepNumber: number;
  steps: ReadonlyArray<ActivationStep>;
}) => { activeTools: string[]; system?: string } {
  return ({ stepNumber, steps }) => {
    const final = prepareFinalAnswerStep({
      stepNumber,
      maxSteps,
      persistentGuidance,
    });
    if (final.activeTools !== undefined && final.system !== undefined) {
      return { activeTools: final.activeTools, system: final.system };
    }
    return {
      activeTools: computeActiveToolNames({
        coreNames,
        persistedNames,
        steps,
        availableNames,
      }),
    };
  };
}
