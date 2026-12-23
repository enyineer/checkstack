import React from "react";
import { StepList, useOpenStepHere, useStepList } from "@checkstack/ui";
import type {
  ActionInput,
  ActionPath,
  ConditionGuardInput,
  ActionPathStep,
} from "@checkstack/automation-common";
import { makeOutcomeCondition } from "./outcomes.logic";
import {
  actionDisplayName,
  assignDefaultIds,
  collectActionIds,
  duplicateAction,
  makeEmptyAction,
  makeProviderAction,
} from "./action-helpers";
import { ActionEditor } from "./ActionEditor";
import { AddItemButton } from "./AddItemDialog";
import { defaultForKind } from "./condition-kind";
import { useAutomationDefinitionContext } from "./AutomationDefinitionContext";
import { useAutomationRegistry } from "./registry-context";

type Slot = ActionPathStep["slot"];

export interface ActionListEditorProps {
  value: ActionInput[];
  onChange: (next: ActionInput[]) => void;
  /** Path of the parent action — empty array means we're at the root. */
  parentPath: ActionPath;
  /**
   * Describes which child slot of the parent contains this list. Drives
   * `ActionPathStep`s for nested resolution. Use `{ slot: "root" }` at the
   * top of the editor; composite cards pass their own (`"choose-when"` with
   * `whenIndex`, `"parallel"`, `"repeat"`, `"sequence"`, `"choose-else"`).
   */
  slotForChildren: { slot: Slot; whenIndex?: number };
  disabled?: boolean;
}

/**
 * Sortable list of actions, built on the shared `StepList` (`@checkstack/ui`):
 *
 *   1. **Reorder** - drag, keyboard (Space, arrows) and explicit Move up /
 *      Move down buttons, announced to screen readers. Every step has a stable
 *      client-side key (`useStableKeys`: follows the step object across edits,
 *      deletes, reorders and undo, never written into the definition). It is
 *      the React key, the drag id and the editor panel's item id, so the open
 *      step stays open whatever happens to its siblings.
 *
 *   2. **Path computation** - each child's `ActionPath` is the parent
 *      path plus a final segment describing the child's position. The
 *      segment's `slot` comes from `slotForChildren`; the `index` is
 *      the child's position in the array.
 *
 *   3. **Add menu** - the shared Add dialog lets the operator decide the
 *      step's type up front: a concrete provider action (preset via
 *      `makeProviderAction`) or a structural building block. Composite
 *      kinds start with an empty child list, which the operator fills via
 *      the nested add-step picker.
 */
export const ActionListEditor: React.FC<ActionListEditorProps> = ({
  value,
  onChange,
  parentPath,
  slotForChildren,
  disabled,
}) => {
  const { definition } = useAutomationDefinitionContext();
  const { actions } = useAutomationRegistry();
  const openItemHere = useOpenStepHere();

  const list = useStepList<ActionInput>({
    steps: value,
    onStepsChange: onChange,
    keyPrefix: "act",
    noun: "Step",
    // Clone with FRESH ids deduped against every id in the automation so the
    // copy never collides with the original (or any sibling/nested step).
    cloneStep: ({ step }) =>
      duplicateAction(step, collectActionIds(definition.actions)),
    getLabel: ({ step }) =>
      actionDisplayName(
        step,
        (qualified) => actions.find((a) => a.qualifiedId === qualified)?.displayName,
      ),
  });

  const childPathAt = (index: number): ActionPath => [
    ...parentPath,
    {
      slot: slotForChildren.slot,
      whenIndex: slotForChildren.whenIndex,
      index,
    },
  ];

  const appendStep = (action: ActionInput): void => {
    // Auto-assign log-friendly default ids (deduped against every id already
    // used anywhere in the automation), covering the new step and any
    // children composite kinds prime themselves with. The operator can
    // rename them in the card.
    const taken = collectActionIds(definition.actions);
    const [fresh] = assignDefaultIds([action], taken);
    const stableId = list.append(fresh!);
    // Open the new step's editor right away.
    openItemHere({ itemId: `action:${stableId}`, rowId: stableId });
  };

  return (
    <div className="space-y-2">
      <StepList
        list={list}
        disabled={disabled}
        emptyState={
          <p className="text-xs italic text-muted-foreground">
            Step 3, "Then": add what should happen, for example send a notification
            or create a ticket.
          </p>
        }
        renderStep={({
          step,
          index,
          stepKey,
          dragHandleProps,
          reorder,
          onStepChange: onStepChange,
          onDelete,
          onDuplicate,
        }) => (
          <ActionEditor
            value={step}
            onChange={onStepChange}
            onDelete={onDelete}
            onDuplicate={onDuplicate}
            path={childPathAt(index)}
            definition={definition}
            stableId={stepKey}
            dragHandleProps={dragHandleProps}
            reorder={reorder}
            disabled={disabled}
          />
        )}
      />
      <AddItemButton
        label="Add step"
        addPoint="actions"
        disabled={disabled}
        onAdd={(payload) => {
          switch (payload.type) {
            case "provider-action": {
              appendStep(makeProviderAction(payload.qualifiedId));
              break;
            }
            case "action-kind": {
              appendStep(makeEmptyAction(payload.kind));
              break;
            }
            case "condition": {
              // A condition picked inside actions becomes a condition step
              // that stops the run unless it holds.
              const guard = makeEmptyAction("condition") as ConditionGuardInput;
              appendStep({ ...guard, condition: defaultForKind(payload.kind) });
              break;
            }
            case "outcome-condition": {
              const guard = makeEmptyAction("condition") as ConditionGuardInput;
              appendStep({
                ...guard,
                condition: makeOutcomeCondition({
                  outcomeId: payload.outcomeId,
                  target: payload.target,
                }),
              });
              break;
            }
            default: {
              break;
            }
          }
        }}
      />
    </div>
  );
};
