import React from "react";
import { HelpButton, HelpLabel } from "./HelpLabel";
import {
  ActionCard,
  type ActionCardMenuItem,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  DynamicForm,
  DurationInput,
  TemplateValueInput,
  Toggle,
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  VariablePicker,
  type TemplateCompletionProvider,
  type VariableNode,
  IdText,
} from "@checkstack/ui";
import {
  AUTOMATION_DURATION_FIELDS,
  type Trigger,
  type Window,
} from "@checkstack/automation-common";
import { DwellInput } from "./DwellInput";
import { WINDOW_REFIRE_LABELS, optionsOf } from "./select-options";
import { useAutomationRegistry, useVariableScope } from "./registry-context";
import { AddItemButton } from "./AddItemDialog";
import {
  ItemPanelPortal,
  SELECTED_ROW_CLASS,
  useItemPanelItem,
  useOpenItemHere,
} from "./ItemPanel";
import { useStableKeys } from "./useStableKeys";
import { useTriggerIssues } from "./editor-validation";
import { triggerKey } from "./validation-visibility";
import { useCardErrorVisibility } from "./validation-visibility-context";
import { useActionOptionResolvers } from "./useActionOptionResolvers";
import {
  collectTriggerIds,
  defaultTriggerId,
  makeTrigger,
} from "./trigger-helpers";
import { summarizeTrigger } from "./item-summary";
import { OutcomeTriggerCard } from "./OutcomeTriggerCard";
import { useTargetNames } from "./target/TargetNamesContext";
import {
  TriggerFilterField,
  buildTriggerFilterDefinition,
} from "./TriggerFilterField";

export interface TriggersEditorProps {
  value: Trigger[];
  onChange: (next: Trigger[]) => void;
  disabled?: boolean;
}

/**
 * Editor for the automation's `triggers` array. Each trigger card has:
 *
 *   - Event picker (combobox over `listTriggers()` from the registry).
 *   - Optional operator-assigned `id` field — used as a discriminator
 *     in `choose: when: trigger.id == "x"` expressions.
 *   - Optional `filter` template that gates the trigger before any
 *     action runs.
 *   - When the selected trigger declares a `configSchema`, a
 *     DynamicForm renders the per-trigger configuration (e.g.
 *     `cronPattern` for `automation.cron`, `intervalSeconds` for
 *     `automation.interval`).
 *
 * The triggers list itself isn't drag-reorderable — order doesn't
 * affect runtime behaviour for triggers (any matching trigger fires
 * the automation), and a static list keeps the UI calmer.
 */
export const TriggersEditor: React.FC<TriggersEditorProps> = ({
  value,
  onChange,
  disabled,
}) => {
  const openItemHere = useOpenItemHere();
  // Client-side keys that follow each trigger (not its index), so the open
  // editor stays on its trigger when another one is removed or on undo.
  const { keys, claim } = useStableKeys({ items: value, prefix: "trg" });
  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle className="flex items-center gap-1 text-base">
          Triggers (when)
          <HelpButton helpId="trigger.event" subject="Triggers" />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 p-3">
        {value.length === 0 && (
          <p className="text-xs italic text-muted-foreground">
            Step 1, "When": add what should start this automation, such as an
            incident being created or a schedule. It needs at least one trigger.
          </p>
        )}
        {value.map((trigger, index) => (
          <TriggerCard
            key={keys[index]}
            stableKey={keys[index]!}
            index={index}
            value={trigger}
            onChange={(next) => {
              const list = [...value];
              list[index] = next;
              onChange(list);
            }}
            onRemove={() => onChange(value.filter((_, i) => i !== index))}
            onDuplicate={() => {
              // Clone the trigger with a fresh, unique id (deduped against
              // every sibling) inserted directly after the original.
              const taken = collectTriggerIds(value);
              const { id: _id, ...rest } = trigger;
              const id = defaultTriggerId(rest, taken);
              onChange([
                ...value.slice(0, index + 1),
                { ...rest, id },
                ...value.slice(index + 1),
              ]);
            }}
            disabled={disabled}
            // Ids of the other triggers — used to keep this trigger's
            // auto-filled id unique when the operator clears the field.
            siblingIds={collectTriggerIds(value.filter((_, i) => i !== index))}
          />
        ))}
        <AddItemButton
          label="Add trigger"
          addPoint="triggers"
          disabled={disabled}
          onAdd={(payload) => {
            if (payload.type !== "trigger" && payload.type !== "outcome-trigger") return;
            // Assign a unique default id up front (deduped against existing
            // triggers) so the new trigger is immediately referenceable as
            // `trigger.id` and the field shows a value rather than blank.
            const base = makeTrigger({
              event: payload.event,
              taken: collectTriggerIds(value),
            });
            // An outcome picked target-first keeps the target it was picked for.
            const trigger =
              payload.type === "outcome-trigger" && payload.target
                ? { ...base, target: payload.target }
                : base;
            const key = claim({ item: trigger, index: value.length });
            onChange([...value, trigger]);
            openItemHere({ itemId: `trigger:${key}`, rowId: `trigger-${key}` });
          }}
        />
      </CardContent>
    </Card>
  );
};

const TriggerCard: React.FC<{
  stableKey: string;
  index: number;
  value: Trigger;
  onChange: (next: Trigger) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  disabled?: boolean;
  siblingIds: Set<string>;
}> = ({
  stableKey,
  index,
  value,
  onChange,
  onRemove,
  onDuplicate,
  disabled,
  siblingIds,
}) => {
  const { triggers } = useAutomationRegistry();
  const selected = triggers.find((t) => t.qualifiedId === value.event);
  // Connection-backed triggers (e.g. Jira issue lifecycle) declare a
  // `connectionProviderId` so their connection / project pickers resolve
  // through the same bridge the action editor uses.
  const optionsResolvers = useActionOptionResolvers(
    selected?.connectionProviderId,
  );
  const issues = useTriggerIssues(index);
  const panel = useItemPanelItem({
    itemId: `trigger:${stableKey}`,
    rowId: `trigger-${stableKey}`,
  });
  const { visible: showErrors, touch } = useCardErrorVisibility({
    key: triggerKey({ id: value.id, index }),
  });
  // Leaving the editor counts as touching the card.
  const wasSelected = React.useRef(false);
  React.useEffect(() => {
    if (wasSelected.current && !panel.selected) touch();
    wasSelected.current = panel.selected;
  }, [panel.selected, touch]);

  // Templates inside the filter / config see only the selected
  // trigger's payload — there are no other triggers, no upstream
  // actions, and no variables in scope at filter-evaluation time.
  const filterScopeDefinition = React.useMemo(
    () => buildTriggerFilterDefinition(value.event),
    [value.event],
  );
  const { expressionCompletion, variableNodes } =
    useVariableScope({
      definition: filterScopeDefinition,
      path: [{ slot: "root", index: 0 }],
    });

  const outcome = selected?.outcome;
  const title = selected?.displayName ?? value.event ?? "Trigger";
  const names = useTargetNames();
  const summary = summarizeTrigger(value, {
    outcomeLabel: outcome ? selected?.displayName : undefined,
    names,
  });

  const menuItems: ActionCardMenuItem[] = disabled
    ? []
    : [
        { label: "Duplicate", icon: "Copy", onClick: onDuplicate },
        {
          label: "Delete",
          icon: "Trash",
          onClick: () => {
            panel.close();
            onRemove();
          },
          variant: "destructive",
        },
      ];

  // Id, filter, dwell and rate: inline for a plain trigger, under "More
  // options" for an outcome trigger.
  const advancedFields = (
    <>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <HelpLabel helpId="trigger.id" htmlFor={`trigger-id-${index}`}>
            ID
          </HelpLabel>
          <Input
            id={`trigger-id-${index}`}
            value={value.id ?? ""}
            onChange={(event) =>
              onChange({
                ...value,
                id: event.target.value || undefined,
              })
            }
            onBlur={() => {
              // Never leave the id blank: re-fill a unique default
              // so the trigger stays referenceable as `trigger.id`
              // and is distinguishable from sibling triggers.
              if (value.id) return;
              onChange({
                ...value,
                id: defaultTriggerId(value, siblingIds),
              });
            }}
            placeholder="Generated on blur"
            disabled={disabled}
            className="font-mono text-xs"
          />
        </div>
      </div>
      <TriggerFilterField
        id={`trigger-filter-${index}`}
        event={value.event}
        value={value.filter}
        onChange={(next) => onChange({ ...value, filter: next })}
        disabled={disabled}
      />
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Toggle
            aria-label="Dwell: fire only if the matched state still holds"
            checked={value.for !== undefined}
            onCheckedChange={(checked) =>
              onChange({
                ...value,
                for: checked ? { minutes: 30 } : undefined,
              })
            }
            disabled={disabled}
          />
          <HelpLabel helpId="trigger.dwell" subject="Dwell">
            Dwell: fire only if the matched state still holds after
          </HelpLabel>
        </div>
        {value.for !== undefined && (
          <DwellInput
            value={value.for}
            onChange={(next) => onChange({ ...value, for: next })}
            disabled={disabled}
          />
        )}
      </div>
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Toggle
            aria-label="Rate: fire only after N occurrences within a window"
            checked={value.window !== undefined}
            onCheckedChange={(checked) =>
              onChange({
                ...value,
                window: checked
                  ? { count: 3, minutes: 60, refire: "every" }
                  : undefined,
              })
            }
            disabled={disabled}
          />
          <HelpLabel helpId="trigger.window" subject="Rate">
            Rate: fire only after N occurrences within a window
          </HelpLabel>
        </div>
        {value.window !== undefined && (
          <WindowInput
            value={value.window}
            onChange={(next) => onChange({ ...value, window: next })}
            completionProvider={expressionCompletion}
            variableNodes={variableNodes}
            contextKeyLabel={selected?.contextKeyLabel}
            disabled={disabled}
          />
        )}
      </div>
    </>
  );

  return (
    <>
      <ActionCard
        id={`trigger-${stableKey}`}
        title={title}
        summary={summary}
        category={outcome ? "Outcome" : "Trigger"}
        icon={outcome ? "Target" : "Zap"}
        onOpenSheet={panel.open}
        actions={menuItems}
        errors={showErrors ? issues : undefined}
        className={panel.selected ? SELECTED_ROW_CLASS : undefined}
      />
      <ItemPanelPortal
        item={panel}
        title={title}
        description={outcome ? "Outcome trigger" : "Trigger"}
      >
        {selected && outcome ? (
          <OutcomeTriggerCard
            value={value}
            onChange={onChange}
            info={selected}
            outcome={outcome}
            disabled={disabled}
            optionsResolvers={optionsResolvers}
            moreOptions={advancedFields}
          />
        ) : (
          <>
            {selected && (
              // Read-only context for the configured trigger — the event/kind is
              // chosen up front in the Add dialog, so it isn't editable here.
              <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                <Badge variant="outline" className="text-[10px]">
                  <IdText value={selected.ownerPluginId} />
                </Badge>
                <span className="min-w-0">{selected.description}</span>
                <HelpButton helpId="trigger.event" subject="Triggers" />
              </div>
            )}
            {selected?.configSchema && (
              <div className="space-y-1">
                <Label className="text-xs">Trigger configuration</Label>
                <DynamicForm
                  schema={selected.configSchema}
                  optionsResolvers={optionsResolvers}
                  value={value.config ?? {}}
                  onChange={(next) => onChange({ ...value, config: next })}
                />
              </div>
            )}
            <div className="rounded-lg border border-border/60 bg-muted/20 p-3 space-y-3">
              {advancedFields}
            </div>
          </>
        )}
      </ItemPanelPortal>
    </>
  );
};

/**
 * Editor for a trigger's windowed-count / rate gate. Count + minutes number
 * inputs, a re-fire mode select, and an optional "Partition by" expression
 * that overrides the dimension the count is bucketed by. Matches the
 * surrounding compact editor style.
 */
const WindowInput: React.FC<{
  value: Window;
  onChange: (next: Window) => void;
  /**
   * BARE-expression completion provider (`expressionCompletion` from
   * `useVariableScope`) — `partitionBy` is evaluated like a condition (no
   * `{{ }}` wrapper), so it uses the same provider the condition expression
   * field does, NOT the template provider used for `{{ }}` fields.
   */
  completionProvider: TemplateCompletionProvider;
  /** Hierarchical scope for the "fx" VariablePicker insert affordance. */
  variableNodes: VariableNode[];
  /** Built-in partition dimension label (e.g. "system"); undefined ⇒ per automation. */
  contextKeyLabel?: string;
  disabled?: boolean;
}> = ({
  value,
  onChange,
  completionProvider,
  variableNodes,
  contextKeyLabel,
  disabled,
}) => {
  const defaultPartition = contextKeyLabel
    ? `per ${contextKeyLabel}`
    : "per automation";
  const baseId = React.useId();
  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <Label htmlFor={`${baseId}-within`} className="text-xs">
          Within
        </Label>
        <DurationInput
          id={`${baseId}-within`}
          {...AUTOMATION_DURATION_FIELDS.window}
          value={value.minutes}
          // A cleared value stays visible with its "at least" message.
          onChange={(next: number | undefined) => onChange({ ...value, minutes: next ?? 0 })}
          disabled={disabled}
        />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`${baseId}-count`} className="text-xs">
            Occurrences
          </Label>
          <Input
            id={`${baseId}-count`}
            type="number"
            min={1}
            max={1000}
            value={value.count}
            onChange={(e) => {
              const count = Number.parseInt(e.target.value, 10);
              onChange({ ...value, count: Number.isFinite(count) ? count : 1 });
            }}
            disabled={disabled}
            className="text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${baseId}-refire`} className="text-xs">
            Fire
          </Label>
          <Select
            value={value.refire}
            onValueChange={(next) =>
              onChange({ ...value, refire: next === "once" ? "once" : "every" })
            }
            disabled={disabled}
          >
            <SelectTrigger id={`${baseId}-refire`} className="text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {optionsOf(WINDOW_REFIRE_LABELS).map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {WINDOW_REFIRE_LABELS[value.refire].description}
          </p>
        </div>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <HelpLabel helpId="trigger.partitionBy">Partition by</HelpLabel>
          {!disabled && (
            <VariablePicker
              scope={variableNodes}
              onSelect={(path) => {
                // partitionBy is a bare expression — insert the raw path, not
                // a `{{ … }}`-wrapped reference (matches the condition editor).
                const before = value.partitionBy ?? "";
                const sep =
                  before.length > 0 && !before.endsWith(" ") ? " " : "";
                onChange({ ...value, partitionBy: `${before}${sep}${path}` });
              }}
            />
          )}
        </div>
        <TemplateValueInput
          value={value.partitionBy ?? ""}
          onChange={(next) =>
            // Store the RAW value (don't `.trim()` on change): trimming strips
            // the trailing space the user must type to reach the operator
            // stage, swallowing it mid-type. Only a blank / whitespace-only
            // value clears the field. The gate trims when it evaluates.
            onChange({
              ...value,
              partitionBy: next.trim() === "" ? undefined : next,
            })
          }
          placeholder={`Leave blank to count ${defaultPartition}`}
          mode="expression"
          completionProvider={completionProvider}
          disabled={disabled}
        />
        <p className="text-muted-foreground text-xs">
          Bare expression (no <code>{"{{ }}"}</code>) for the key the count is
          bucketed by. Blank counts {defaultPartition}.
        </p>
      </div>
    </div>
  );
};
