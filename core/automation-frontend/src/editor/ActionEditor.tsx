import React from "react";
import { HelpButton } from "./HelpLabel";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  ActionCard,
  type ActionCardMenuItem,
  type ActionCardProps,
  Checkbox,
  cn,
  Input,
  StepPanelPortal,
  STEP_SELECTED_CLASS,
  useStepPanelItem,
  Label,
} from "@checkstack/ui";
import type {
  ActionInput,
  ActionPath,
  AutomationDefinition,
  AutomationFieldHelpId,
  ChooseInput,
  ConditionGuardInput,
  DelayInput,
  ParallelInput,
  ProviderAction,
  RepeatInput,
  SequenceInput,
  SetSubjectInput,
  FindArtifactInput,
  CloseArtifactInput,
  StopInput,
  VariablesInput,
  WaitForTriggerInput,
  WaitUntilInput,
} from "@checkstack/automation-common";
import {
  ACTION_KIND_META,
  actionDisplayName,
  actionKindOf,
  collectActionIds,
  defaultActionId,
} from "./action-helpers";
import { isResultUsed, summarizeAction, withResultNote } from "./item-summary";
import { useTargetNames } from "./target/TargetNamesContext";
import { viaLabelFor } from "./via-label";
import { useAutomationRegistry, useVariableScope } from "./registry-context";
import { actionPathToDefPath, useActionIssues, useNestedIssueCount } from "./editor-validation";
import { countLabel } from "@checkstack/common";
import { actionKey } from "./validation-visibility";
import { useCardErrorVisibility } from "./validation-visibility-context";
import {
  ConditionGuardActionBody,
  DelayActionBody,
  ProviderActionBody,
  SetSubjectActionBody,
  FindArtifactActionBody,
  CloseArtifactActionBody,
  StopActionBody,
  VariablesActionBody,
  WaitForTriggerActionBody,
  WaitUntilActionBody,
} from "./action-leaf-cards";
import {
  ChooseActionBody,
  ParallelActionBody,
  RepeatActionBody,
  SequenceActionBody,
} from "./action-composite-cards";

export interface ActionEditorProps {
  value: ActionInput;
  onChange: (next: ActionInput) => void;
  onDelete: () => void;
  /** Clone this action (fresh ids) directly after itself. Omit to hide. */
  onDuplicate?: () => void;
  path: ActionPath;
  definition: AutomationDefinition;
  dragHandleProps?: ActionCardProps["dragHandleProps"];
  /** Move up / Move down handlers of the step's list (omit outside a list). */
  reorder?: ActionCardProps["reorder"];
  stableId: string;
  disabled?: boolean;
}

/**
 * Compact "eyebrow" label for the action's secondary metadata
 * fields (type / id / description / failure behavior). Deliberately
 * smaller and quieter than the `DynamicForm` config field labels so the
 * action's own configuration stays the focal point of the card.
 */
const MetaField: React.FC<{
  label: string;
  htmlFor?: string;
  helpId?: AutomationFieldHelpId;
  children: React.ReactNode;
}> = ({ label, htmlFor, helpId, children }) => (
  <div className="space-y-1.5">
    <span className="flex items-center gap-1">
      <Label
        htmlFor={htmlFor}
        className="leading-normal block text-xs font-medium text-muted-foreground"
      >
        {label}
      </Label>
      {helpId && <HelpButton helpId={helpId} subject={label} />}
    </span>
    {children}
  </div>
);

/**
 * Dispatch component — given an `ActionInput`, picks the right card
 * body and wraps it in a shared `ActionCard` from `@checkstack/ui` so
 * every action has the same collapsible header, enable toggle, drag
 * handle, and delete button.
 *
 * Re-deriving the kind on every render is fine: the discriminator is
 * structural and cheap to check.
 */
export const ActionEditor: React.FC<ActionEditorProps> = ({
  value,
  onChange,
  onDelete,
  onDuplicate,
  path,
  definition,
  dragHandleProps,
  reorder,
  stableId,
  disabled,
}) => {
  const { actions, triggers, outcomes, artifactTypes } = useAutomationRegistry();
  const targetNames = useTargetNames();
  const kind = actionKindOf(value);
  const meta = ACTION_KIND_META[kind];
  const panel = useStepPanelItem({
    itemId: `action:${stableId}`,
    rowId: stableId,
  });
  const {
    templateProperties,
    variableNodes,
    templateCompletion,
    expressionCompletion,
    typeDefinitions,
    shellEnvVars,
  } = useVariableScope({
    definition,
    path,
  });

  const title = actionDisplayName(value, (qualified) =>
    actions.find((a) => a.qualifiedId === qualified)?.displayName,
  );

  // The author's own note wins; else the card says what the step does.
  const producedBy =
    "action" in value && typeof value.action === "string"
      ? actions.find((a) => a.qualifiedId === value.action)?.produces
      : undefined;
  const summary = withResultNote({
    summary:
      value.description ??
      summarizeAction(value, {
        targets: targetNames,
        action: (id) => actions.find((a) => a.qualifiedId === id)?.description,
        trigger: (id) => triggers.find((t) => t.qualifiedId === id)?.displayName,
        result: (id) => artifactTypes.find((t) => t.qualifiedId === id)?.displayName,
        outcome: (id) => outcomes.find((o) => o.qualifiedId === id)?.conditionLabel,
      }),
    used:
      producedBy !== undefined &&
      value.id !== undefined &&
      isResultUsed({ definition, id: value.id }),
  });

  const enabledValue = value.enabled !== false;
  const ownIssues = useActionIssues(path);
  const nested = useNestedIssueCount(path);
  // While its editor is open the steps inside show their own problems.
  const issues =
    nested > 0 && !panel.selected
      ? [...ownIssues, `${countLabel({ count: nested, singular: "problem" })} in the steps inside`]
      : ownIssues;
  const { visible: showErrors, touch } = useCardErrorVisibility({
    key: actionKey({ id: stableId }),
    path: actionPathToDefPath(path),
    open: panel.open,
  });
  // Leaving the editor counts as touching the card.
  const wasSelected = React.useRef(false);
  React.useEffect(() => {
    if (wasSelected.current && !panel.selected) touch();
    wasSelected.current = panel.selected;
  }, [panel.selected, touch]);
  const lastStep = path.at(-1);
  const via = lastStep
    ? viaLabelFor({ slot: lastStep.slot, whenIndex: lastStep.whenIndex })
    : undefined;
  // `id` auto-fills on blur, so it isn't a meaningful "advanced was
  // customized" signal; open the metadata disclosure only when the operator
  // set a description or flipped the failure behavior.
  const hasAdvancedMeta =
    value.description !== undefined || value.continue_on_error === true;

  // Validation issues (structural + inline-script type errors) surface only as
  // the card's error badge - never auto-open the sheet. Auto-opening would pop
  // multiple sheets at once when several cards have errors (e.g. every script
  // action after a trigger change), so the badge is the single, calm signal and
  // the operator clicks in for detail.

  const menuItems: ActionCardMenuItem[] = disabled
    ? []
    : [
        {
          label: enabledValue ? "Turn off" : "Turn on",
          icon: enabledValue ? "PowerOff" : "Power",
          onClick: () => onChange({ ...value, enabled: !enabledValue }),
        },
        ...(onDuplicate
          ? [
              {
                label: "Duplicate",
                icon: "Copy" as const,
                onClick: onDuplicate,
              },
            ]
          : []),
        {
          label: "Delete",
          icon: "Trash",
          onClick: () => {
            panel.close();
            onDelete();
          },
          variant: "destructive",
        },
      ];

  return (
    <>
      <ActionCard
        id={stableId}
        title={title}
        summary={summary}
        category={meta.label}
        icon={meta.icon}
        enabled={enabledValue}
        onOpenSheet={panel.open}
        actions={menuItems}
        dragHandleProps={disabled ? undefined : dragHandleProps}
        reorder={disabled ? undefined : reorder}
        selected={panel.selected}
        errors={showErrors ? issues : undefined}
        className={panel.selected ? STEP_SELECTED_CLASS : undefined}
      />
      <StepPanelPortal
        item={panel}
        title={title}
        description={meta.label}
        via={via}
      >
      <div className="space-y-4">
        <ActionBody
          kind={kind}
          value={value}
          onChange={onChange}
          path={path}
          templateProperties={templateProperties}
          variableNodes={variableNodes}
          templateCompletion={templateCompletion}
          expressionCompletion={expressionCompletion}
          typeDefinitions={typeDefinitions}
          shellEnvVars={shellEnvVars}
          disabled={disabled}
        />

        {/* Per-action metadata — id, description, failure behavior — tucked
            behind a collapsed disclosure so the action's own configuration
            above reads as the primary content of the card. The action's kind
            is fixed at creation; to change it, add a new step and delete this
            one. Enable/disable lives on the card header, not here. */}
        <Accordion
          mode="optional"
          defaultValue={hasAdvancedMeta ? "advanced" : undefined}
          className="w-full"
        >
          <AccordionItem value="advanced" className="border-b-0">
            <AccordionTrigger className="py-2 text-xs hover:no-underline">
              <span className="text-xs font-medium text-muted-foreground">
                Advanced
              </span>
            </AccordionTrigger>
            <AccordionContent className="pb-0">
              <div className="rounded-lg border border-border/60 bg-muted/20 p-3 space-y-3">
                <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                  <MetaField label="Name in templates" htmlFor={`${stableId}-id`} helpId="action.id">
                    <Input
                      id={`${stableId}-id`}
                      value={value.id ?? ""}
                      onChange={(event) =>
                        onChange({
                          ...value,
                          id: event.target.value || undefined,
                        })
                      }
                      onBlur={() => {
                        // Never leave the id blank: re-fill a unique,
                        // log-friendly default so the action stays
                        // referenceable (artifacts.<id>.<name>) and parseable
                        // in run logs.
                        if (value.id) return;
                        const taken = collectActionIds(definition.actions);
                        onChange({
                          ...value,
                          id: defaultActionId(value, taken),
                        });
                      }}
                      placeholder="Filled in for you"
                      disabled={disabled}
                      className="text-xs"
                    />
                  </MetaField>

                  <MetaField label="Description" htmlFor={`${stableId}-desc`}>
                    <Input
                      id={`${stableId}-desc`}
                      value={value.description ?? ""}
                      onChange={(event) =>
                        onChange({
                          ...value,
                          description: event.target.value || undefined,
                        })
                      }
                      placeholder="A note for your team"
                      disabled={disabled}
                      className="text-xs"
                    />
                  </MetaField>
                </div>

                <MetaField label="If this step fails" helpId="action.continueOnError">
                  <Label
                    className={cn(
"font-normal leading-normal",
                      "flex h-8 items-center gap-2 select-none",
                      disabled ? "cursor-not-allowed" : "cursor-pointer",
                    )}
                  >
                    <Checkbox
                      checked={value.continue_on_error === true}
                      disabled={disabled}
                      onCheckedChange={(checked) =>
                        onChange({ ...value, continue_on_error: checked })
                      }
                    />
                    <span className="text-xs font-normal text-muted-foreground">
                      Go on with the next step
                    </span>
                  </Label>
                </MetaField>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>
      </StepPanelPortal>
    </>
  );
};

const ActionBody: React.FC<{
  kind: ReturnType<typeof actionKindOf>;
  value: ActionInput;
  onChange: (next: ActionInput) => void;
  path: ActionPath;
  templateProperties: Array<{ path: string; type: string; description?: string }>;
  variableNodes: Parameters<typeof ConditionGuardActionBody>[0]["variableNodes"];
  templateCompletion: Parameters<typeof DelayActionBody>[0]["completionProvider"];
  expressionCompletion: Parameters<
    typeof ConditionGuardActionBody
  >[0]["completionProvider"];
  typeDefinitions: string;
  shellEnvVars: Parameters<typeof ProviderActionBody>[0]["shellEnvVars"];
  disabled?: boolean;
}> = ({
  kind,
  value,
  onChange,
  path,
  templateProperties,
  variableNodes,
  templateCompletion,
  expressionCompletion,
  typeDefinitions,
  shellEnvVars,
  disabled,
}) => {
  switch (kind) {
    case "action": {
      return (
        <ProviderActionBody
          value={value as ProviderAction}
          onChange={(next) => onChange(next)}
          templateProperties={templateProperties}
          completionProvider={templateCompletion}
          typeDefinitions={typeDefinitions}
          shellEnvVars={shellEnvVars}
          disabled={disabled}
        />
      );
    }
    case "choose": {
      return (
        <ChooseActionBody
          value={value as ChooseInput}
          onChange={(next) => onChange(next)}
          path={path}
          variableNodes={variableNodes}
          expressionCompletion={expressionCompletion}
          disabled={disabled}
        />
      );
    }
    case "parallel": {
      return (
        <ParallelActionBody
          value={value as ParallelInput}
          onChange={(next) => onChange(next)}
          path={path}
          disabled={disabled}
        />
      );
    }
    case "repeat": {
      return (
        <RepeatActionBody
          value={value as RepeatInput}
          onChange={(next) => onChange(next)}
          path={path}
          completionProvider={templateCompletion}
          disabled={disabled}
        />
      );
    }
    case "variables": {
      return (
        <VariablesActionBody
          value={value as VariablesInput}
          onChange={(next) => onChange(next)}
          templateProperties={templateProperties}
          disabled={disabled}
        />
      );
    }
    case "condition": {
      return (
        <ConditionGuardActionBody
          value={value as ConditionGuardInput}
          onChange={(next) => onChange(next)}
          variableNodes={variableNodes}
          completionProvider={expressionCompletion}
          disabled={disabled}
        />
      );
    }
    case "stop": {
      return (
        <StopActionBody
          value={value as StopInput}
          onChange={(next) => onChange(next)}
          disabled={disabled}
        />
      );
    }
    case "wait_for_trigger": {
      return (
        <WaitForTriggerActionBody
          value={value as WaitForTriggerInput}
          onChange={(next) => onChange(next)}
          disabled={disabled}
        />
      );
    }
    case "wait_until": {
      return (
        <WaitUntilActionBody
          value={value as WaitUntilInput}
          onChange={(next) => onChange(next)}
          variableNodes={variableNodes}
          completionProvider={expressionCompletion}
          disabled={disabled}
        />
      );
    }
    case "sequence": {
      return (
        <SequenceActionBody
          value={value as SequenceInput}
          onChange={(next) => onChange(next)}
          path={path}
          disabled={disabled}
        />
      );
    }
    case "delay": {
      return (
        <DelayActionBody
          value={value as DelayInput}
          onChange={(next) => onChange(next)}
          completionProvider={templateCompletion}
          disabled={disabled}
        />
      );
    }
    case "set_subject": {
      return (
        <SetSubjectActionBody
          value={value as SetSubjectInput}
          onChange={(next) => onChange(next)}
          completionProvider={templateCompletion}
          disabled={disabled}
        />
      );
    }
    case "find_artifact": {
      return (
        <FindArtifactActionBody
          value={value as FindArtifactInput}
          onChange={(next) => onChange(next)}
          completionProvider={templateCompletion}
          disabled={disabled}
        />
      );
    }
    case "close_artifact": {
      return (
        <CloseArtifactActionBody
          value={value as CloseArtifactInput}
          onChange={(next) => onChange(next)}
          completionProvider={templateCompletion}
          disabled={disabled}
        />
      );
    }
  }
};
