/**
 * What every part of the step editor needs from the editor around it: the
 * secrets it may offer, the completion for one step, and whether the host can
 * keep the secret mapping in step. Provided once by `HttpStepsField`.
 */
import React from "react";
import type { TemplateCompletionProvider } from "@checkstack/ui";

export interface FlowEditorContextValue {
  /** Stored secrets the user may pick. */
  secretNames: readonly string[];
  /**
   * Whether "Insert secret" works: the host lets the editor change the
   * secret mapping together with the steps.
   */
  canInsertSecrets: boolean;
  /**
   * Make a stored secret available to the flow (adds its mapping) and return
   * the `${{ env.NAME }}` text to write into a field.
   */
  referenceSecret: (args: { secretName: string }) => string;
  /** Completion for the fields of the step at `index` (earlier steps and secrets). */
  completionFor: (args: { index: number }) => TemplateCompletionProvider;
  disabled: boolean;
}

const FlowEditorContext = React.createContext<FlowEditorContextValue | undefined>(undefined);

export const FlowEditorProvider: React.FC<{
  value: FlowEditorContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <FlowEditorContext.Provider value={value}>{children}</FlowEditorContext.Provider>
);

export function useFlowEditor(): FlowEditorContextValue {
  const value = React.useContext(FlowEditorContext);
  if (!value) throw new Error("useFlowEditor needs <FlowEditorProvider>");
  return value;
}
