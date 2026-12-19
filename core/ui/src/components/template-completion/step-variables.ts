import type { CompletionField } from "./template-completion";

/**
 * One variable a step exposes to the steps after it (an extracted token, a
 * response status, a measured duration). Step editors describe their steps in
 * this shape; the completion, the Variables panel and the step badge all read
 * it, so a variable is declared once.
 */
export interface StepVariable {
  /** Variable name, the last segment of `steps.<id>.<name>`. */
  name: string;
  /** Type label shown next to the name ("string", "number", ...). */
  type?: string;
  description?: string;
  /**
   * Holds a secret (a token, a cookie). Its value is masked everywhere the UI
   * shows it and is never offered as an example in a completion.
   */
  sensitive?: boolean;
}

/** A step and the variables it exposes. */
export interface StepVariableGroup {
  /** The step's stable id: the `<id>` of `steps.<id>.<name>`. */
  stepId: string;
  /** Human title of the step, for the panel ("Log in"). */
  title?: string;
  variables: readonly StepVariable[];
}

/** The last run's value of a variable, keyed `stepId` then variable name. */
export type StepVariableValues = Readonly<
  Record<string, Readonly<Record<string, unknown>>>
>;

/** Default namespace of step variables in a template: `steps.<id>.<name>`. */
export const STEP_VARIABLE_NAMESPACE = "steps";

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * The completion fields for `${{ steps.<id>.<name> }}` (or `{{ ... }}`)
 * references. Pass the groups of the steps BEFORE the one being edited, so a
 * step can only reference what already ran. When `values` (the last run) is
 * given, a non-sensitive variable's field shows its last value as an example.
 *
 * A step id or name that is not a plain identifier is written in bracket
 * notation (`steps["log-in"].token`), exactly as the template engine parses it.
 */
export function stepVariableCompletionFields({
  groups,
  values,
  namespace = STEP_VARIABLE_NAMESPACE,
}: {
  groups: readonly StepVariableGroup[];
  values?: StepVariableValues;
  namespace?: string;
}): CompletionField[] {
  const fields: CompletionField[] = [];
  for (const group of groups) {
    for (const variable of group.variables) {
      const path = `${namespace}.${group.stepId}.${variable.name}`;
      const last = values?.[group.stepId]?.[variable.name];
      const field: CompletionField = {
        path,
        templateRef: templateRefFor({
          namespace,
          stepId: group.stepId,
          name: variable.name,
        }),
        type: variable.type ?? "string",
        description:
          variable.description ??
          (group.title ? `From step "${group.title}"` : undefined),
        ...(last !== undefined && !variable.sensitive
          ? { example: `last run: ${previewValue(last)}` }
          : {}),
      };
      fields.push(field);
    }
  }
  return fields;
}

/** The template reference of a step variable (dot or bracket notation). */
export function templateRefFor({
  namespace = STEP_VARIABLE_NAMESPACE,
  stepId,
  name,
}: {
  namespace?: string;
  stepId: string;
  name: string;
}): string {
  const id = IDENTIFIER.test(stepId) ? `.${stepId}` : `[${JSON.stringify(stepId)}]`;
  const variable = IDENTIFIER.test(name) ? `.${name}` : `[${JSON.stringify(name)}]`;
  return `${namespace}${id}${variable}`;
}

const MAX_PREVIEW = 40;

function previewValue(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  return text.length > MAX_PREVIEW ? `${text.slice(0, MAX_PREVIEW - 1)}…` : text;
}

/** Concatenate field sources (e.g. step variables plus platform secrets). */
export function mergeCompletionFields(
  ...sources: ReadonlyArray<readonly CompletionField[]>
): CompletionField[] {
  return sources.flatMap((source) => [...source]);
}
