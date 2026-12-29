import React from "react";
import { HelpButton, HelpLabel } from "./HelpLabel";
import { Plus } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  TemplateValueInput,
  TimeOfDayInput,
  Toggle,
  VariablePicker,
  type TemplateCompletionProvider,
  type VariableNode,
  SegmentedControl,
  DeleteIconButton,
} from "@checkstack/ui";
import type {
  ConditionInput,
  NumericStateCondition,
  OutcomeCondition,
  StateCondition,
  TimeCondition,
} from "@checkstack/automation-common";
import {
  CONDITION_KIND_GROUPS,
  CONDITION_KIND_META,
  defaultForKind,
  kindOf,
  type ConditionKind,
} from "./condition-kind";
import { SystemEntityPicker } from "./SystemEntityPicker";
import { OutcomeConditionCard } from "./OutcomeConditionCard";
import { DwellInput } from "./DwellInput";
import {
  HEALTH_STATUS_LABELS,
  NUMERIC_OPERATOR_LABELS,
  optionsOf,
  type NumericOperator,
} from "./select-options";

export interface ConditionEditorProps {
  value: ConditionInput;
  onChange: (next: ConditionInput) => void;
  variableNodes: VariableNode[];
  /**
   * Staged completion provider (expression mode) for the inline
   * expression input. Conditions are bare expressions - no `{{ }}`
   * wrapper - so this is the `expressionCompletion` from
   * `useVariableScope`. The hierarchical `variableNodes` powers the
   * explicit "fx" picker.
   */
  completionProvider: TemplateCompletionProvider;
  /** Render without the wrapping card - used when inlining inside an action card. */
  bare?: boolean;
  /**
   * Suppress the inline kind `Select`. Used only for the top-level condition in
   * the Conditions-section sheet, where the kind is chosen up front via
   * the Add dialog (swap kind = delete + re-add, matching actions).
   * Nested combinator children and the action `condition`-guard body do NOT
   * set this, so their inline selector stays. The `expr` "fx" picker still
   * renders when the kind is `expr`, even with the selector hidden.
   */
  hideKindSelector?: boolean;
  /** Read-only: outcome conditions hide their edit controls. */
  disabled?: boolean;
  depth?: number;
}

/**
 * Recursive editor over the `ConditionInput` union. Each level renders a
 * kind selector plus the matching body:
 *
 *   - expression  - TemplateValueInput + the VariablePicker "fx" trigger.
 *   - and / or     - list of child conditions (recursive).
 *   - not          - single child condition.
 *   - numeric_state - value (path/template) + operator + threshold.
 *   - time          - after / before (TimeOfDayInput) + weekday + timezone.
 *   - state         - entity + status + optional dwell (DurationInput).
 *
 * The raw expression stays the escape hatch for anything the structured
 * variants don't cover. No depth cap - operator can nest arbitrarily.
 */
export const ConditionEditor: React.FC<ConditionEditorProps> = ({
  value,
  onChange,
  variableNodes,
  completionProvider,
  bare,
  hideKindSelector,
  disabled,
  depth = 0,
}) => {
  const kind = kindOf(value);

  const body = (
    <div className="space-y-2">
      {/* The top row holds the kind selector and the `expr` "fx" picker. Render
          it when EITHER is present; omit it entirely (e.g. hidden selector on a
          non-expr top-level condition) so no empty row remains. */}
      {(!hideKindSelector || kind === "expr") && (
        <div className="flex items-center gap-2">
          {!hideKindSelector && (
            <Select
              value={kind}
              disabled={disabled}
              onValueChange={(next) =>
                onChange(defaultForKind(next as ConditionKind))
              }
            >
              <SelectTrigger controlSize="sm" className="w-40 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {/* Structured kinds are the common case and lead the list. */}
                {/* Raw expression stays the escape hatch for anything the
                    structured variants don't cover — de-emphasized at the
                    bottom (Advanced), but still reachable. */}
                {CONDITION_KIND_GROUPS.map((group, index) => (
                  <React.Fragment key={group}>
                    {index > 0 && <SelectSeparator />}
                    <SelectGroup>
                      <SelectLabel>{group}</SelectLabel>
                      {Object.values(CONDITION_KIND_META)
                        .filter((meta) => meta.group === group)
                        .map((meta) => (
                          <SelectItem key={meta.kind} value={meta.kind}>
                            {meta.label}
                          </SelectItem>
                        ))}
                    </SelectGroup>
                  </React.Fragment>
                ))}
                {/* An outcome needs an outcome id, so it is added from the
                    Add dialog's Outcomes tab; listed here only so a nested
                    outcome condition shows its kind. */}
                {kind === "outcome" && (
                  <>
                    <SelectSeparator />
                    <SelectGroup>
                      <SelectLabel>Outcomes</SelectLabel>
                      <SelectItem value="outcome" disabled>
                        Outcome
                      </SelectItem>
                    </SelectGroup>
                  </>
                )}
              </SelectContent>
            </Select>
          )}
          {kind === "expr" && <HelpButton helpId="condition.expression" subject="Expression" />}
          {kind === "expr" && (
            <VariablePicker
              scope={variableNodes}
              onSelect={(path) => {
                // Conditions are bare expressions - insert the raw path,
                // not a `{{ … }}`-wrapped reference.
                const before = typeof value === "string" ? value : "";
                const sep =
                  before.length > 0 && !before.endsWith(" ") ? " " : "";
                onChange(`${before}${sep}${path}`);
              }}
            />
          )}
        </div>
      )}

      {kind === "expr" && (
        <TemplateValueInput
          value={typeof value === "string" ? value : ""}
          onValueChange={(next) => onChange(next)}
          placeholder="e.g. trigger.payload.severity == &quot;high&quot;"
          mode="expression"
          completionProvider={completionProvider}
        />
      )}

      {kind === "numeric_state" && (
        <NumericStateBody
          value={value as NumericStateCondition}
          onChange={onChange}
          variableNodes={variableNodes}
          completionProvider={completionProvider}
        />
      )}

      {kind === "time" && (
        <TimeBody value={value as TimeCondition} onChange={onChange} />
      )}

      {kind === "state" && (
        <StateBody value={value as StateCondition} onChange={onChange} />
      )}

      {kind === "outcome" && (
        <OutcomeConditionCard
          value={value as OutcomeCondition}
          onChange={onChange}
          disabled={disabled}
        />
      )}

      {(kind === "and" || kind === "or") && (
        <CombinatorList
          kind={kind}
          children={
            kind === "and"
              ? (value as { and: ConditionInput[] }).and
              : (value as { or: ConditionInput[] }).or
          }
          onChange={(nextChildren) =>
            onChange(
              kind === "and"
                ? { and: nextChildren }
                : { or: nextChildren },
            )
          }
          variableNodes={variableNodes}
          completionProvider={completionProvider}
          disabled={disabled}
          depth={depth + 1}
        />
      )}

      {kind === "not" && (
        <ConditionEditor
          value={(value as { not: ConditionInput }).not}
          onChange={(next) => onChange({ not: next })}
          variableNodes={variableNodes}
          completionProvider={completionProvider}
          disabled={disabled}
          bare
          depth={depth + 1}
        />
      )}
    </div>
  );

  if (bare) return body;
  return (
    <Card>
      <CardContent className="p-3">{body}</CardContent>
    </Card>
  );
};

// ─── numeric_state ─────────────────────────────────────────────────────

type NumericOp = NumericOperator;
type NumericBounds = Pick<NumericStateCondition["numeric_state"], "above" | "below">;

function numericOpOf(c: NumericBounds): NumericOp {
  if (c.above !== undefined && c.below !== undefined) return "between";
  if (c.below !== undefined) return "below";
  return "above";
}

const NumericStateBody: React.FC<{
  value: NumericStateCondition;
  onChange: (next: ConditionInput) => void;
  variableNodes: VariableNode[];
  completionProvider: TemplateCompletionProvider;
}> = ({ value, onChange, variableNodes, completionProvider }) => {
  const ns = value.numeric_state;
  // An emptied bound is not another comparison: the operator chosen here stays
  // for as long as the bounds are the ones written here. Bounds that came from
  // elsewhere (undo, YAML) decide it themselves.
  const [own, setOwn] = React.useState<{ op: NumericOp } & NumericBounds>();
  const op = own && own.above === ns.above && own.below === ns.below ? own.op : numericOpOf(ns);
  const patch = (next: Partial<NumericStateCondition["numeric_state"]>, nextOp = op) => {
    const merged = { ...ns, ...next };
    setOwn({ op: nextOp, above: merged.above, below: merged.below });
    onChange({ numeric_state: merged });
  };

  return (
    <div className="space-y-2 border-l border-border pl-3">
      <div className="space-y-1">
        <HelpLabel helpId="condition.numericState" subject="Numeric condition">
          Value (path or template)
        </HelpLabel>
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <TemplateValueInput
              value={typeof ns.value === "string" ? ns.value : String(ns.value)}
              onValueChange={(next) => patch({ value: next })}
              placeholder="e.g. health.system.p95_latency_ms"
              mode="expression"
              completionProvider={completionProvider}
            />
          </div>
          <VariablePicker
            scope={variableNodes}
            onSelect={(path) => patch({ value: path })}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={op}
          onValueChange={(next) => {
            // Reset to a clean shape for the chosen operator.
            if (next === "above") {
              patch({ above: ns.above ?? 0, below: undefined }, next);
            } else if (next === "below") {
              patch({ above: undefined, below: ns.below ?? 0 }, next);
            } else {
              patch({ above: ns.above ?? 0, below: ns.below ?? 0 }, "between");
            }
          }}
        >
          <SelectTrigger className="w-32 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {optionsOf(NUMERIC_OPERATOR_LABELS).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {op !== "below" && (
          <Input
            type="number"
            className="w-28"
            placeholder="above"
            aria-label="Above"
            value={ns.above ?? ""}
            onChange={(event) =>
              patch({
                above:
                  event.target.value === ""
                    ? undefined
                    : Number(event.target.value),
              })
            }
          />
        )}
        {op !== "above" && (
          <Input
            type="number"
            className="w-28"
            placeholder="below"
            aria-label="Below"
            value={ns.below ?? ""}
            onChange={(event) =>
              patch({
                below:
                  event.target.value === ""
                    ? undefined
                    : Number(event.target.value),
              })
            }
          />
        )}
      </div>
    </div>
  );
};

// ─── time ──────────────────────────────────────────────────────────────

const WEEKDAYS: Array<{ value: number; label: string }> = [
  { value: 0, label: "Sun" },
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

const TimeBody: React.FC<{
  value: TimeCondition;
  onChange: (next: ConditionInput) => void;
}> = ({ value, onChange }) => {
  const t = value.time;
  const patch = (next: Partial<TimeCondition["time"]>) =>
    onChange({ time: { ...t, ...next } });
  const weekdays = t.weekday ?? [];

  return (
    <div className="space-y-3 border-l border-border pl-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <HelpLabel helpId="condition.time" subject="Time condition">
            After
          </HelpLabel>
          <TimeOfDayInput
            value={t.after ?? null}
            onValueChange={(next) => patch({ after: next ?? undefined })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Before</Label>
          <TimeOfDayInput
            value={t.before ?? null}
            onValueChange={(next) => patch({ before: next ?? undefined })}
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Weekdays (any when none selected)</Label>
        <SegmentedControl
          mode="multiple"
          wrap
          size="sm"
          ariaLabel="Weekdays"
          options={WEEKDAYS.map((d) => ({
            value: String(d.value),
            label: d.label,
          }))}
          value={weekdays.map(String)}
          onValueChange={(next) => {
            const days = next.map(Number).toSorted((a, b) => a - b);
            patch({ weekday: days.length > 0 ? days : undefined });
          }}
        />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Timezone (IANA, defaults to UTC)</Label>
        <Input
          className="max-w-xs font-mono text-xs"
          value={t.timezone ?? ""}
          placeholder="e.g. Europe/Berlin"
          onChange={(event) =>
            patch({ timezone: event.target.value || undefined })
          }
        />
      </div>
    </div>
  );
};

// ─── state ─────────────────────────────────────────────────────────────

const StateBody: React.FC<{
  value: StateCondition;
  onChange: (next: ConditionInput) => void;
}> = ({ value, onChange }) => {
  const s = value.state;
  const patch = (next: Partial<StateCondition["state"]>) =>
    onChange({ state: { ...s, ...next } });
  const hasDwell = s.for !== undefined;

  return (
    <div className="space-y-2 border-l border-border pl-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <HelpLabel helpId="condition.state" subject="System state condition">
            System
          </HelpLabel>
          <SystemEntityPicker
            value={s.entity}
            onChange={(next) => patch({ entity: next })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Status</Label>
          <Select
            value={s.status}
            onValueChange={(next) =>
              patch({ status: next as StateCondition["state"]["status"] })
            }
          >
            <SelectTrigger className="text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {optionsOf(HEALTH_STATUS_LABELS).map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Toggle
          ariaLabel="Require held for a minimum duration"
          checked={hasDwell}
          onCheckedChange={(checked) =>
            patch({ for: checked ? { minutes: 30 } : undefined })
          }
        />
        <Label className="text-xs">Require held for a minimum duration</Label>
      </div>
      {s.for !== undefined && (
        <DwellInput value={s.for} onChange={(next) => patch({ for: next })} />
      )}
    </div>
  );
};

const CombinatorList: React.FC<{
  kind: "and" | "or";
  children: ConditionInput[];
  onChange: (next: ConditionInput[]) => void;
  variableNodes: VariableNode[];
  completionProvider: TemplateCompletionProvider;
  disabled?: boolean;
  depth: number;
}> = ({ children: items, onChange, variableNodes, completionProvider, disabled, depth }) => (
  <div className="space-y-2 border-l border-border pl-3">
    {items.map((child, index) => (
      <div key={index} className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <ConditionEditor
            value={child}
            onChange={(next) => {
              const nextChildren = [...items];
              nextChildren[index] = next;
              onChange(nextChildren);
            }}
            variableNodes={variableNodes}
            completionProvider={completionProvider}
            disabled={disabled}
            bare
            depth={depth}
          />
        </div>
        <DeleteIconButton
          label="Remove condition"
          size="sm"
          onClick={() => onChange(items.filter((_, i) => i !== index))}
        />
      </div>
    ))}
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={() => onChange([...items, ""])}
      className="h-7 text-xs"
    >
      <Plus className="mr-1 h-3 w-3" />
      Add clause
    </Button>
  </div>
);
