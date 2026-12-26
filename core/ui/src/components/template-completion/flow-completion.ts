/**
 * Completion of `${{ steps.<id>.<name> }}` and `${{ env.<NAME> }}` in a step
 * flow's templated fields (an HTTP flow's URL, header or body, a browser step's
 * text). Wraps the shared template completion so a reference is
 * always written with its `$` (a bare `{{ steps.x.y }}` is an environment
 * template and would not resolve). See `flow-completion.test.ts`.
 */
import type { FieldCompletionProvider } from "@checkstack/frontend-api";
import {
  createTemplateCompletionProvider,
  type CompletionField,
} from "./template-completion";
import type { TemplateCompletionProvider } from "../TemplateValueInput";
import {
  mergeCompletionFields,
  stepVariableCompletionFields,
  type StepVariableGroup,
  type StepVariableValues,
} from "./step-variables";

/** Completion fields for the secrets a flow can read (`env.API_PASSWORD`). */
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
 * A provider for one step: the variables of the steps before it, the flow's
 * secrets and, when the form has one, its own template completion
 * (`{{ environment.baseUrl }}`). `read` is called on every request, so the
 * list follows the edits without rebuilding the provider.
 *
 * Two syntaxes meet here: `${{ ... }}` is a runtime reference this editor owns,
 * `{{ ... }}` is the form's environment template. After `${{` only the first
 * is offered. After a bare `{{` both are, each written with its own delimiter.
 */
export function createFlowCompletionProvider({
  read,
  host,
}: {
  read: () => {
    groups: readonly StepVariableGroup[];
    values?: StepVariableValues;
    envNames: readonly string[];
  };
  /** The host form's completion (`environment.*`, ...), if any. */
  host?: FieldCompletionProvider;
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
    const own = inner({ value, cursor });
    const open = value.slice(0, cursor).lastIndexOf("{{");
    if (open === -1) return own;
    if (value[open - 1] === "$") return own;
    // A bare `{{`: the form's template completion applies too.
    const theirs = host?.({ value, cursor }) ?? null;
    if (!own && !theirs) return null;
    const items = [
      ...(own
        ? own.items.map((item) => ({ ...item, insertText: `\${{ ${item.insertText}` }))
        : []),
      ...(theirs
        ? theirs.items.map((item) => ({
            ...item,
            // Re-anchored at the `{{`, so both kinds of row replace the same range.
            insertText: `${value.slice(open, theirs.replaceStart)}${item.insertText}`,
          }))
        : []),
    ];
    return { heading: "Fields", replaceStart: open, replaceEnd: cursor, items };
  };
}
