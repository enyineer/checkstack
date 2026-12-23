import { createRegisteredContext } from "@checkstack/frontend-api";
import React from "react";
import {
  mergeReads,
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
  resolveVariableScope,
  type ActionInfo,
  type ActionPath,
  type ArtifactTypeInfo,
  type AutomationDefinition,
  type ExampleScopeResult,
  type OutcomeInfo,
  type TriggerInfo,
  type VariableEntry,
} from "@checkstack/automation-common";
import type {
  ShellEnvVar,
  TemplateCompletionProvider,
  TemplateProperty,
  VariableNode,
} from "@checkstack/ui";
import { createTemplateCompletionProvider } from "@checkstack/ui";
import {
  TEMPLATE_FILTERS,
  fieldsToShellEnvVars,
  flattenScopeToFields,
} from "./template-helpers";
import {
  attachExamples,
  exampleShortLabel,
  formatExample,
  lookupExample,
  resolveExampleValues,
} from "./example-values";
import {
  choiceFromParam,
  effectiveExampleScope,
  exampleScopeQueryInput,
  exampleSeedKey,
  type ExampleDataChoice,
} from "./example-data.logic";
import { useAutomationDefinitionContext } from "./AutomationDefinitionContext";
import { generateAutomationContextTypes } from "../script-context";

/**
 * Registry context — loads the trigger / action / artifact-type catalog
 * once, exposes it via hooks, and provides a `useVariableScope(path)`
 * shortcut so every template field in the visual editor can get the
 * right `templateProperties` without re-running the scope resolver
 * by hand. The scope hook also returns the hierarchical
 * `VariableNode[]` tree used by `VariablePicker`.
 *
 * Loaded eagerly because: (a) the catalog is small (dozens of items
 * total), (b) every action card in the visual editor needs to look up
 * its own action info to render the right config form, (c) the scope
 * resolver needs the action catalog to compute upstream artifact
 * entries.
 */
interface RegistryContextValue {
  triggers: TriggerInfo[];
  /**
   * Registered outcomes (`listOutcomes`), condition-only ones included: the
   * source of the Outcomes tab's condition entries and the outcome condition
   * card.
   */
  outcomes: OutcomeInfo[];
  actions: ActionInfo[];
  artifactTypes: ArtifactTypeInfo[];
  /** True until all registry queries have resolved. */
  loading: boolean;
  /**
   * Set when a registry query failed (or the caller may not read it): the
   * lists above are then empty because they could not be read, NOT because
   * nothing is registered. The editor shows the error with a retry.
   */
  registryError?: Error;
  /** Re-run the failed registry queries. */
  retryRegistry: () => void;
  /**
   * Id of the automation being edited, if saved. Undefined for a new,
   * unsaved automation. Used by the example-data picker and the tests.
   */
  automationId?: string;
  /**
   * The editor-level example data every test tool shares: latest run, a
   * picked past run, or the schema example.
   */
  exampleChoice: ExampleDataChoice;
  setExampleChoice: (next: ExampleDataChoice) => void;
  /**
   * What `getExampleScope` returned for the choice (redacted run values, or
   * the schema example with `missingRunId` when the picked run is gone).
   * Undefined while loading, for an unsaved automation, and for the
   * "Schema example" choice (built client-side, see `useExampleScope`).
   */
  exampleScope?: ExampleScopeResult;
  /** True while the example data for the current choice is loading. */
  exampleLoading: boolean;
}

const RegistryContext = createRegisteredContext<RegistryContextValue | null>(
  "automation-frontend.RegistryContext",
  null,
);

export const AutomationRegistryProvider: React.FC<{
  children: React.ReactNode;
  automationId?: string;
  /** Run preselected as example data (`?exampleRun=<runId>`). */
  initialExampleRunId?: string;
  /** Called when the author picks other example data (URL sync). */
  onExampleChoiceChange?: (choice: ExampleDataChoice) => void;
}> = ({ children, automationId, initialExampleRunId, onExampleChoiceChange }) => {
  const client = usePluginClient(AutomationApi);
  const triggers = client.listTriggers.useGatedQuery();
  const actions = client.listActions.useGatedQuery();
  const artifactTypes = client.listArtifactTypes.useGatedQuery();
  const outcomes = client.listOutcomes.useGatedQuery();
  // ONE example-data choice for every test tool. Example values come from the
  // chosen run (the latest by default), redacted by the backend, which only
  // reads runs of THIS automation. A never-saved automation and the "Schema
  // example" choice use schema samples instead, built client-side.
  const [exampleChoice, setExampleChoiceState] =
    React.useState<ExampleDataChoice>(() =>
      choiceFromParam({ value: initialExampleRunId }),
    );
  // Keep the latest callback without re-creating the setter (context value).
  const onChoiceChangeRef = React.useRef(onExampleChoiceChange);
  onChoiceChangeRef.current = onExampleChoiceChange;
  const setExampleChoice = React.useCallback((next: ExampleDataChoice) => {
    setExampleChoiceState(next);
    onChoiceChangeRef.current?.(next);
  }, []);
  // Memoized so the context value below stays referentially stable.
  const exampleInput = React.useMemo(
    () => exampleScopeQueryInput({ automationId, choice: exampleChoice }),
    [automationId, exampleChoice],
  );
  const exampleScope = client.getExampleScope.useGatedQuery(
    exampleInput ?? { automationId: "" },
    { enabled: exampleInput !== undefined, gcTime: 0 },
  );

  const registry = mergeReads<unknown, boolean>({
    reads: [triggers, actions, artifactTypes, outcomes],
    combine: () => true,
  });
  const failure = registry.state === "error" ? registry.error : undefined;
  const denied = registry.state === "denied";
  const registryError = React.useMemo(
    () =>
      failure ??
      (denied
        ? new Error("You are not allowed to read the automation registry.")
        : undefined),
    [failure, denied],
  );
  const retryRegistry = registry.refetch;
  const triggersData = readyData(triggers);
  const outcomesData = readyData(outcomes);
  const actionsData = readyData(actions);
  const artifactTypesData = readyData(artifactTypes);
  // Example values have a neutral fallback (the schema example).
  const exampleScopeData = readyData(exampleScope);
  const exampleScopeLoading = exampleScope.state === "loading";

  const value = React.useMemo<RegistryContextValue>(
    () => ({
      triggers: triggersData?.items ?? [],
      outcomes: outcomesData?.items ?? [],
      actions: actionsData?.items ?? [],
      artifactTypes: artifactTypesData?.items ?? [],
      loading: registry.state === "loading",
      registryError,
      retryRegistry: () => void retryRegistry(),
      automationId,
      exampleChoice,
      setExampleChoice,
      exampleScope: exampleInput ? exampleScopeData : undefined,
      exampleLoading: exampleInput !== undefined && exampleScopeLoading,
    }),
    [
      triggersData,
      outcomesData,
      actionsData,
      artifactTypesData,
      registry.state,
      registryError,
      retryRegistry,
      automationId,
      exampleChoice,
      setExampleChoice,
      exampleInput,
      exampleScopeData,
      exampleScopeLoading,
    ],
  );

  return (
    <RegistryContext.Provider value={value}>
      {children}
    </RegistryContext.Provider>
  );
};

export function useAutomationRegistry(): RegistryContextValue {
  const ctx = React.useContext(RegistryContext);
  if (!ctx) {
    throw new Error(
      "useAutomationRegistry must be used inside <AutomationRegistryProvider>",
    );
  }
  return ctx;
}

/**
 * The example scope a test tool seeds its editable input with (real run
 * values, else a schema example over the automation's triggers), and a seed
 * key that changes whenever the example data does, so a tool can drop an
 * author's edit made against the previous example data.
 */
export function useExampleScope(): {
  scope: ExampleScopeResult | undefined;
  seedKey: string;
} {
  const { exampleScope, exampleChoice, triggers } = useAutomationRegistry();
  const { definition } = useAutomationDefinitionContext();
  const events = React.useMemo(
    () => definition.triggers.map((t) => t.event),
    [definition.triggers],
  );
  return React.useMemo(() => {
    const scope = effectiveExampleScope({
      result: exampleScope,
      events,
      triggers,
    });
    return { scope, seedKey: exampleSeedKey({ choice: exampleChoice, scope }) };
  }, [exampleScope, exampleChoice, events, triggers]);
}

/**
 * Resolve the variable scope at a specific action path inside the given
 * automation definition. Returned in both formats the editor needs:
 *
 *   - `templateProperties` for `TemplateValueInput`'s `{{` autocomplete.
 *   - `variableNodes` for `VariablePicker`'s hierarchical tree.
 *
 * Re-runs whenever the definition or path changes — small enough that
 * memoising is a clarity win, not a perf necessity.
 */
export function useVariableScope(args: {
  definition: AutomationDefinition;
  path: ActionPath;
}): {
  /**
   * Flat field list for the legacy `templateProperties` shorthand —
   * consumed by `DynamicForm` config fields that only need simple
   * `{{ path }}` insertion.
   */
  templateProperties: TemplateProperty[];
  /** Hierarchical tree for the explicit "fx" `VariablePicker`. */
  variableNodes: VariableNode[];
  /**
   * Staged completion provider for `{{ … }}` template fields (filter
   * templates, delay templates, …). Fields → comparators/filters →
   * enum values.
   */
  templateCompletion: TemplateCompletionProvider;
  /**
   * Staged completion provider for bare expression fields (conditions /
   * `choose: when` clauses) — same staging, no `{{ }}` wrapper.
   */
  expressionCompletion: TemplateCompletionProvider;
  /**
   * Monaco `addExtraLib` declarations for inline-script action editors
   * (`Run script (TypeScript)`). Types `context.trigger.payload` as a
   * discriminated union over the automation's subscribed triggers, plus
   * `context.artifacts` / `context.var` / `context.repeat` in scope at
   * this action position — so the script editor autocompletes the real
   * runtime context instead of falling back to an untyped default.
   */
  typeDefinitions: string;
  /**
   * `$CHECKSTACK_*` env var names a shell script action receives, for the
   * shell editor's `$` autocomplete. Mirrors what the backend injects at
   * run time (shell scripts read context from env vars, not `{{ }}`).
   */
  shellEnvVars: ShellEnvVar[];
} {
  const { triggers, actions, artifactTypes, exampleScope } =
    useAutomationRegistry();
  return React.useMemo(() => {
    const exampleValues = resolveExampleValues({
      result: exampleScope,
      events: args.definition.triggers.map((t) => t.event),
      triggers,
    });
    const scope = resolveVariableScope({
      definition: args.definition,
      triggers,
      actions,
      artifactTypes,
      path: args.path,
    });
    const fields = flattenScopeToFields(scope).map((field) => {
      if (!exampleValues) return field;
      const text = formatExample(
        lookupExample({ ref: field.templateRef, values: exampleValues }),
      );
      return text === undefined
        ? field
        : {
            ...field,
            example: `${text} (${exampleShortLabel({ values: exampleValues })})`,
          };
    });
    const { typeDefinitions } = generateAutomationContextTypes({
      definition: args.definition,
      triggers,
      actions: actions.map((a) => ({
        qualifiedId: a.qualifiedId,
        produces: a.produces,
      })),
      artifactTypes,
      path: args.path,
    });
    return {
      templateProperties: fields.map((f) => ({
        path: f.path,
        templateRef: f.templateRef,
        type: f.type,
        description: f.description,
        enumValues: f.enumValues,
      })),
      variableNodes: attachExamples({
        nodes: scope.entries.map((child) => toNode(child)),
        values: exampleValues,
      }),
      templateCompletion: createTemplateCompletionProvider({
        fields,
        filters: [...TEMPLATE_FILTERS],
        mode: "template",
      }),
      expressionCompletion: createTemplateCompletionProvider({
        fields,
        filters: [...TEMPLATE_FILTERS],
        mode: "expression",
      }),
      typeDefinitions,
      shellEnvVars: fieldsToShellEnvVars(fields),
    };
  }, [args.definition, args.path, triggers, actions, artifactTypes, exampleScope]);
}

function toNode(entry: VariableEntry): VariableNode {
  return {
    path: entry.path,
    templateRef: entry.templateRef,
    type: entry.type,
    description: entry.description,
    children: entry.children?.map((child) => toNode(child)),
    conditionalOnTriggers: entry.conditionalOnTriggers,
  };
}
