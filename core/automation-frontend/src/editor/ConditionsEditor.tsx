import React from "react";
import { useOptionalAutomationDefinition } from "./AutomationDefinitionContext";
import { subjectAvailability } from "./outcomes.logic";
import { HelpButton } from "./HelpLabel";
import {
  ActionCard,
  type ActionCardMenuItem,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  type TemplateCompletionProvider,
  type VariableNode,
} from "@checkstack/ui";
import type { ConditionInput } from "@checkstack/automation-common";
import { AddItemButton } from "./AddItemDialog";
import { ConditionEditor } from "./ConditionEditor";
import { defaultForKind } from "./condition-kind";
import {
  ItemPanelPortal,
  SELECTED_ROW_CLASS,
  useItemPanelItem,
  useOpenItemHere,
} from "./ItemPanel";
import { useStableKeys } from "./useStableKeys";
import { useConditionIssues } from "./editor-validation";
import { conditionKey } from "./validation-visibility";
import { useCardErrorVisibility } from "./validation-visibility-context";
import { summarizeCondition } from "./item-summary";
import { makeOutcomeCondition } from "./outcomes.logic";
import { useAutomationRegistry } from "./registry-context";
import { useTargetNames } from "./target/TargetNamesContext";

/**
 * Top-level pre-run conditions. Every condition in this list must pass
 * for the actions section to even start — same semantics as Home
 * Assistant's `condition:` block.
 *
 * Each condition reuses the recursive `ConditionEditor`, so combinators
 * (`and` / `or` / `not`) nest the same way they do inside an inline
 * `choose: when` clause.
 *
 * Variable scope at this point is just `trigger.*` — no upstream
 * variables or artifacts exist before the action list starts. We get
 * that scope from the same `useVariableScope` hook by passing the root
 * path; the parent computes it once and threads it down here.
 */
export const ConditionsEditor: React.FC<{
  value: ConditionInput[];
  onChange: (next: ConditionInput[]) => void;
  variableNodes: VariableNode[];
  completionProvider: TemplateCompletionProvider;
  disabled?: boolean;
}> = ({ value, onChange, variableNodes, completionProvider, disabled }) => {
  const openItemHere = useOpenItemHere();
  // Client-side keys that follow each condition (not its index), so the open
  // editor stays on its condition when another one is removed or on undo.
  const { keys, claim } = useStableKeys({ items: value, prefix: "cnd" });
  return (
  <Card>
    <CardHeader className="border-b">
      <CardTitle className="flex items-center gap-1 text-base">
        Conditions (if)
        <HelpButton helpId="condition.kind" subject="Conditions" />
      </CardTitle>
    </CardHeader>
    <CardContent className="space-y-2 p-3">
      {value.length === 0 && (
        <p className="text-xs italic text-muted-foreground">
          Step 2, "If" (optional): add a condition to run the actions only when
          it holds, for example only for critical severity or only at night.
        </p>
      )}
      {value.map((condition, index) => (
        <ConditionCard
          key={keys[index]}
          stableKey={keys[index]!}
          index={index}
          value={condition}
          onChange={(next) => {
            const list = [...value];
            list[index] = next;
            onChange(list);
          }}
          onRemove={() => onChange(value.filter((_, i) => i !== index))}
          onDuplicate={() =>
            // Conditions carry no id, so a structural clone (inserted
            // directly after the original) is all that's needed.
            onChange([
              ...value.slice(0, index + 1),
              structuredClone(condition),
              ...value.slice(index + 1),
            ])
          }
          variableNodes={variableNodes}
          completionProvider={completionProvider}
          disabled={disabled}
        />
      ))}
      <AddItemButton
        label="Add condition"
        addPoint="conditions"
        disabled={disabled}
        onAdd={(payload) => {
          let condition: ConditionInput;
          if (payload.type === "condition") condition = defaultForKind(payload.kind);
          else if (payload.type === "outcome-condition") {
            condition = makeOutcomeCondition({
              outcomeId: payload.outcomeId,
              target: payload.target,
            });
          } else return;
          const key = claim({ item: condition, index: value.length });
          onChange([...value, condition]);
          openItemHere({ itemId: `condition:${key}`, rowId: `condition-${key}` });
        }}
      />
    </CardContent>
  </Card>
  );
};

const ConditionCard: React.FC<{
  stableKey: string;
  index: number;
  value: ConditionInput;
  onChange: (next: ConditionInput) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  variableNodes: VariableNode[];
  completionProvider: TemplateCompletionProvider;
  disabled?: boolean;
}> = ({
  stableKey,
  index,
  value,
  onChange,
  onRemove,
  onDuplicate,
  variableNodes,
  completionProvider,
  disabled,
}) => {
  const issues = useConditionIssues(index);
  const panel = useItemPanelItem({
    itemId: `condition:${stableKey}`,
    rowId: `condition-${stableKey}`,
  });

  const { visible: showErrors, touch } = useCardErrorVisibility({
    key: conditionKey({ index }),
  });
  // Leaving the editor counts as touching the card.
  const wasSelected = React.useRef(false);
  React.useEffect(() => {
    if (wasSelected.current && !panel.selected) touch();
    wasSelected.current = panel.selected;
  }, [panel.selected, touch]);

  const { triggers, outcomes } = useAutomationRegistry();
  const names = useTargetNames();
  const definition = useOptionalAutomationDefinition();
  const subjectCardinality = React.useMemo(
    () =>
      subjectAvailability({
        definition: definition ?? { triggers: [], conditions: [], actions: [] },
        triggers,
      }).cardinality,
    [definition, triggers],
  );
  const summary = summarizeCondition(value, {
    names,
    subjectCardinality,
    outcomeLabel: (id) =>
      outcomes.find((outcome) => outcome.qualifiedId === id)?.conditionLabel ??
      triggers.find((trigger) => trigger.qualifiedId === id)?.outcome?.conditionLabel,
  });
  const title = `Condition ${index + 1}`;

  const menuItems: ActionCardMenuItem[] = disabled
    ? []
    : [
        { label: "Duplicate", icon: "Copy", onClick: onDuplicate },
        {
          label: "Delete",
          icon: "Trash2",
          onClick: () => {
            panel.close();
            onRemove();
          },
          variant: "destructive",
        },
      ];

  return (
    <>
      <ActionCard
        id={`condition-${stableKey}`}
        title={title}
        summary={summary}
        category="Condition"
        icon="Funnel"
        onOpenSheet={panel.open}
        actions={menuItems}
        errors={showErrors ? issues : undefined}
        className={panel.selected ? SELECTED_ROW_CLASS : undefined}
      />
      <ItemPanelPortal item={panel} title={title} description="Pre-run condition">
        <ConditionEditor
          value={value}
          onChange={onChange}
          variableNodes={variableNodes}
          completionProvider={completionProvider}
          disabled={disabled}
          bare
          // Kind is chosen up front in the Add dialog; to change it the
          // operator deletes + re-adds, matching how actions work. Nested
          // clauses keep their inline selector (this prop isn't threaded down).
          hideKindSelector
        />
      </ItemPanelPortal>
    </>
  );
};
