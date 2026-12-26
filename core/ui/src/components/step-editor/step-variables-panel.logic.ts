import {
  templateRefFor,
  type StepVariableGroup,
  type StepVariableValues,
} from "../template-completion/step-variables";

/** What a masked value looks like. Fixed length: the length is not leaked. */
export const MASKED_VALUE = "••••••••";

const MAX_VALUE_CHARS = 120;

/**
 * The text the panel shows for a variable's last value. A sensitive variable
 * is ALWAYS masked (even when its value is empty), a missing value reads as
 * "not set yet" (so the user knows the step has not produced it), and a long
 * value is cut with an ellipsis.
 */
export function displayVariableValue({
  value,
  sensitive,
}: {
  value: unknown;
  sensitive?: boolean;
}): { text: string; state: "masked" | "unset" | "value" } {
  if (sensitive) {
    return { text: MASKED_VALUE, state: value === undefined ? "unset" : "masked" };
  }
  if (value === undefined) return { text: "not set yet", state: "unset" };
  const raw = typeof value === "string" ? value : (JSON.stringify(value) ?? String(value));
  const text =
    raw.length > MAX_VALUE_CHARS ? `${raw.slice(0, MAX_VALUE_CHARS - 1)}…` : raw;
  return { text, state: "value" };
}

export interface VariableRow {
  name: string;
  type?: string;
  description?: string;
  sensitive: boolean;
  /** `steps.<id>.<name>` in the form the template engine parses. */
  reference: string;
  text: string;
  state: "masked" | "unset" | "value";
}

export interface VariableSection {
  stepId: string;
  title: string;
  rows: VariableRow[];
}

/**
 * Sections for the Variables panel: one per step that exposes variables, in
 * step order, with each variable's masked/formatted last value. Steps with no
 * variables are left out.
 */
export function buildVariableSections({
  groups,
  values,
}: {
  groups: readonly StepVariableGroup[];
  values?: StepVariableValues;
}): VariableSection[] {
  return groups
    .filter((group) => group.variables.length > 0)
    .map((group) => ({
      stepId: group.stepId,
      title: group.title ?? group.stepId,
      rows: group.variables.map((variable) => ({
        name: variable.name,
        type: variable.type,
        description: variable.description,
        sensitive: variable.sensitive === true,
        reference: templateRefFor({ stepId: group.stepId, name: variable.name }),
        ...displayVariableValue({
          value: values?.[group.stepId]?.[variable.name],
          sensitive: variable.sensitive,
        }),
      })),
    }));
}

/** The text copied for a variable: its reference inside `${{ }}`. */
export function variableTemplateText({ reference }: { reference: string }): string {
  return `\${{ ${reference} }}`;
}
