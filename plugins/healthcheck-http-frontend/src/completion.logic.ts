/**
 * Completion of `${{ steps.<id>.<name> }}` and `${{ env.<NAME> }}` in a step's
 * URL, header or body. Wraps the shared template completion so a reference is
 * always written with its `$` (a bare `{{ steps.x.y }}` is an environment
 * template and would not resolve). See `completion.logic.test.ts`.
 */
import {
  createTemplateCompletionProvider,
  mergeCompletionFields,
  stepVariableCompletionFields,
  type CompletionField,
  type StepVariableGroup,
  type StepVariableValues,
  type TemplateCompletionProvider,
} from "@checkstack/ui";

/** Completion fields for the flow's secrets (`env.API_PASSWORD`). */
export function envCompletionFields({
  envNames,
}: {
  envNames: readonly string[];
}): CompletionField[] {
  return envNames.map((name) => ({
    path: `env.${name}`,
    templateRef: `env.${name}`,
    type: "secret",
    description: "A secret of this flow (its value is never shown)",
  }));
}

/**
 * A provider for one step: the variables of the steps before it and the
 * flow's secrets. `read` is called on every request, so the list follows the
 * edits without rebuilding the provider.
 */
export function createFlowCompletionProvider({
  read,
}: {
  read: () => {
    groups: readonly StepVariableGroup[];
    values?: StepVariableValues;
    envNames: readonly string[];
  };
}): TemplateCompletionProvider {
  const inner = createTemplateCompletionProvider({
    fields: () => {
      const { groups, values, envNames } = read();
      return mergeCompletionFields(
        stepVariableCompletionFields({ groups, ...(values ? { values } : {}) }),
        envCompletionFields({ envNames }),
      );
    },
    filters: [],
    mode: "template",
  });
  return ({ value, cursor }) => {
    const result = inner({ value, cursor });
    if (!result) return null;
    const open = value.slice(0, cursor).lastIndexOf("{{");
    if (open === -1 || value[open - 1] === "$") return result;
    // Typed `{{` without the dollar sign: take it over, so the pick writes `${{ ... }}`.
    return {
      ...result,
      replaceStart: open,
      items: result.items.map((item) => ({
        ...item,
        insertText: `\${{ ${item.insertText}`,
      })),
    };
  };
}
