import { createRegisteredContext } from "@checkstack/frontend-api";
import React from "react";
import type { AutomationDefinition } from "@checkstack/automation-common";
import type { DynamicFormProps } from "@checkstack/ui";
import { fillStepDefaults, type ConfigHolder } from "./fill-defaults.logic";

/** Applies `fill` to the draft and to the saved copy it is compared with. */
export type FillDefinitionDefaults = (
  fill: (definition: AutomationDefinition) => AutomationDefinition,
) => void;

/**
 * Threads the live `AutomationDefinition` through the editor tree so
 * recursively-rendered cards can resolve their variable scope against
 * the latest state without prop-drilling. Updated by the top-level
 * `AutomationDefinitionEditor` on every edit.
 */
interface AutomationDefinitionContextValue {
  definition: AutomationDefinition;
  onDefaultsFilled?: FillDefinitionDefaults;
}

const AutomationDefinitionContext =
  createRegisteredContext<AutomationDefinitionContextValue | null>(
  "automation-frontend.AutomationDefinitionContext",
  null,
);

export const AutomationDefinitionProvider: React.FC<{
  definition: AutomationDefinition;
  onDefaultsFilled?: FillDefinitionDefaults;
  children: React.ReactNode;
}> = ({ definition, onDefaultsFilled, children }) => {
  const value = React.useMemo(
    () => ({ definition, ...(onDefaultsFilled ? { onDefaultsFilled } : {}) }),
    [definition, onDefaultsFilled],
  );
  return (
    <AutomationDefinitionContext.Provider value={value}>
      {children}
    </AutomationDefinitionContext.Provider>
  );
};

export function useAutomationDefinitionContext(): AutomationDefinitionContextValue {
  const ctx = React.useContext(AutomationDefinitionContext);
  if (!ctx) {
    throw new Error(
      "useAutomationDefinitionContext must be used inside <AutomationDefinitionProvider>",
    );
  }
  return ctx;
}

/**
 * The live definition when rendered inside the editor, else `undefined`
 * (a card mounted on its own, e.g. in a test or a read-only preview).
 */
export function useOptionalAutomationDefinition(): AutomationDefinition | undefined {
  return React.useContext(AutomationDefinitionContext)?.definition;
}

/**
 * `onDefaultsFilled` for the settings form of one step: opening a step never
 * makes the automation "changed". Outside the editor (a preview, a test) the
 * defaults are only shown.
 */
export function useFillStepDefaults(step: ConfigHolder): DynamicFormProps["onDefaultsFilled"] {
  const onDefaultsFilled = React.useContext(AutomationDefinitionContext)?.onDefaultsFilled;
  return (fill) =>
    onDefaultsFilled?.((definition) => fillStepDefaults({ definition, step, fill }));
}
