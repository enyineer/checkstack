import React from "react";
import {
  ActionIcon,
  Button,
  cn,
  DeleteIconButton,
  IconButton,
  Input,
  Panel,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
  Label,
} from "@checkstack/ui";
import {
  RuleExpectedTypeSchema,
  RuleMatchModeSchema,
  RuleOperatorSchema,
  type AssertableFieldDto,
  type RuleSeverity,
  RESULT_VERDICT_WORD,
} from "@checkstack/common";
import { describeRule } from "@checkstack/healthcheck-common";
import { ArrowDown, ArrowUp, MoreHorizontal } from "lucide-react";
import { JsonPathInput, RuleValueInput, VerdictChip, inlineInput, inlineTrigger, type ControlA11y } from "./RuleControls";
import {
  changeRuleField,
  changeRuleJsonPath,
  changeRuleMatch,
  changeRuleOperator,
  EXPECTED_TYPE_LABELS,
  findField,
  MATCH_MODE_LABELS,
  operatorOptions,
  showsMatchMode,
  takesJsonPath,
  withValue,
  withCurrentComparison,
} from "./rule-fields.logic";
import type { RuleControl } from "./rule-issues.logic";
import type { PathSuggestion } from "./path-suggestions.logic";
import type { ItemVerdict } from "./rule-verdict.logic";
import type { AnyRuleInput } from "./rule-tree.logic";

export const SEVERITY_OPTIONS: ReadonlyArray<{ value: RuleSeverity; label: string }> = [
  // What a failing rule makes the RUN: a verdict word (RESULT_VERDICT_WORD).
  { value: "unhealthy", label: RESULT_VERDICT_WORD.failed },
  { value: "degraded", label: RESULT_VERDICT_WORD.degraded },
];

/** "Degraded" chip: shown only when a failure does NOT make the run unhealthy (the default). */
export function SeverityChip({ severity }: { severity: RuleSeverity | undefined }): React.ReactElement | null {
  if (severity !== "degraded") return null;
  return (
    <span className="inline-flex items-center rounded border border-border bg-card px-1.5 py-0.5 text-xs text-status-degraded-text">
      Degraded
    </span>
  );
}

/** Common props of a rule row's control surface (shared with the group header). */
export interface RowFrame {
  /** Base for DOM ids, unique per row. */
  domId: string;
  /** Key prefix for the focus registry and blur keys (the rule / group id). */
  rowId: string;
  readOnly: boolean;
  registerControl: (key: string, element: HTMLElement | null) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: "up" | "down") => void;
  onDuplicate: () => void;
  onDelete: () => void;
  moreOpen: boolean;
  onToggleMore: () => void;
  highlighted: boolean;
}

/** Up / down / more / duplicate / delete buttons of a row or group header. */
export function RowButtons({
  frame,
  noun,
  canDuplicate,
}: {
  frame: RowFrame;
  noun: "rule" | "group";
  canDuplicate: boolean;
}): React.ReactElement | null {
  if (frame.readOnly) return null;
  return (
    <span className="ml-auto flex shrink-0 items-center gap-0.5">
      <IconButton
        ref={(element) => frame.registerControl(`${frame.rowId}:moveUp`, element)}
        size="sm"
        icon={<ArrowUp />}
        label={`Move ${noun} up (Alt+Up)`}
        disabled={!frame.canMoveUp}
        onClick={() => frame.onMove("up")}
      />
      <IconButton
        ref={(element) => frame.registerControl(`${frame.rowId}:moveDown`, element)}
        size="sm"
        icon={<ArrowDown />}
        label={`Move ${noun} down (Alt+Down)`}
        disabled={!frame.canMoveDown}
        onClick={() => frame.onMove("down")}
      />
      <Button
        ref={(element) => frame.registerControl(`${frame.rowId}:more`, element)}
        type="button"
        variant={frame.moreOpen ? "secondary" : "ghost"}
        size="sm"
        className="h-7 w-7 p-0"
        aria-label={`More options for this ${noun}`}
        aria-expanded={frame.moreOpen}
        aria-controls={`${frame.domId}-more`}
        title="More options"
        onClick={frame.onToggleMore}
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </Button>
      <IconButton
        size="sm"
        icon={<ActionIcon kind="duplicate" className="" />}
        label={`Duplicate ${noun}`}
        disabled={!canDuplicate}
        onClick={frame.onDuplicate}
      />
      <DeleteIconButton size="sm" label={`Delete ${noun}`} onClick={frame.onDelete} />
    </span>
  );
}

/** Alt+ArrowUp / Alt+ArrowDown on a row moves it (captured before a Select trigger opens). */
export function moveKeyHandler(frame: RowFrame) {
  return (event: React.KeyboardEvent) => {
    if (frame.readOnly || !event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    event.stopPropagation();
    const direction = event.key === "ArrowUp" ? "up" : "down";
    if (direction === "up" ? frame.canMoveUp : frame.canMoveDown) frame.onMove(direction);
  };
}

export interface RuleRowProps {
  rule: AnyRuleInput;
  /** A group member: no severity of its own (the group's applies). */
  isMember: boolean;
  assertable: ReadonlyArray<AssertableFieldDto>;
  frame: RowFrame;
  onChange: (rule: AnyRuleInput) => void;
  onBlurControl: (control: RuleControl) => void;
  /** Visible issues of this row, by control. */
  issues: ReadonlyMap<RuleControl, string>;
  verdict?: ItemVerdict;
  stale: boolean;
  pathSuggestions: ReadonlyArray<PathSuggestion>;
  canDuplicate: boolean;
  /** Groups this (top-level) rule could move into. */
  groupTargets: ReadonlyArray<{ index: number; name: string }>;
  onMoveIntoGroup: (groupIndex: number) => void;
  onMoveOutOfGroup: () => void;
  /** The rule repeats an earlier one at the same level (a hint, not an issue). */
  duplicate?: boolean;
}

const CONTROL_ORDER: ReadonlyArray<RuleControl> = ["field", "jsonPath", "match", "index", "operator", "value", "expectedType", "id", "rules"];

/**
 * One rule, read as a sentence with inline controls:
 * `[Response time] [is less than] [500] ms`, plus its live verdict against
 * the last test. Severity (top-level rules only), Optional, "Compare as" and
 * group moves live under the row's "More".
 */
export function RuleRow({
  rule,
  isMember,
  assertable,
  frame,
  onChange,
  onBlurControl,
  issues,
  verdict,
  stale,
  pathSuggestions,
  canDuplicate,
  groupTargets,
  onMoveIntoGroup,
  onMoveOutOfGroup,
  duplicate = false,
}: RuleRowProps): React.ReactElement {
  const field = findField({ assertable, field: rule.field });
  const operators = operatorOptions({ field, jsonPath: rule.jsonPath, current: rule.operator });
  const severity = "severity" in rule ? rule.severity : undefined;
  const issueId = (control: RuleControl) => `${frame.domId}-issue-${control}`;
  const a11y = (control: RuleControl): ControlA11y => ({
    id: `${frame.domId}-${control}`,
    invalid: issues.has(control),
    ...(issues.has(control) ? { describedBy: issueId(control) } : {}),
    disabled: frame.readOnly,
    onBlur: () => onBlurControl(control),
    controlRef: (element) => frame.registerControl(`${frame.rowId}:${control}`, element),
  });

  if (frame.readOnly) {
    return (
      <div
        ref={(element) => frame.registerControl(`${frame.rowId}:row`, element)}
        tabIndex={-1}
        className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm outline-none"
      >
        <span>{describeRule({ rule, assertable })}</span>
        {rule.optional && <span className="text-xs text-muted-foreground">(optional)</span>}
        {!isMember && <SeverityChip severity={severity} />}
        {verdict && <VerdictChip verdict={verdict} stale={stale} />}
      </div>
    );
  }

  const fieldA11y = a11y("field");
  const operatorA11y = a11y("operator");
  const matchA11y = a11y("match");
  const indexA11y = a11y("index");
  const typeA11y = a11y("expectedType");
  const visibleIssues = CONTROL_ORDER.filter((control) => issues.has(control));

  return (
    <div
      ref={(element) => frame.registerControl(`${frame.rowId}:row`, element)}
      tabIndex={-1}
      onKeyDownCapture={moveKeyHandler(frame)}
      data-rule-id={frame.rowId}
      className={cn(
        "space-y-1.5 bg-card px-3 py-2 outline-none",
        frame.highlighted && "ring-2 ring-inset ring-primary",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Select
          value={field ? field.field : undefined}
          onValueChange={(name) => {
            const next = findField({ assertable, field: name });
            if (next) onChange(changeRuleField({ rule, field: next }));
          }}
          onOpenChange={(open) => {
            if (!open) fieldA11y.onBlur();
          }}
        >
          <SelectTrigger
            id={fieldA11y.id}
            ref={fieldA11y.controlRef}
            className={inlineTrigger}
            aria-label="Field"
            aria-invalid={fieldA11y.invalid || undefined}
            aria-describedby={fieldA11y.describedBy}
          >
            <SelectValue placeholder="Pick a field" />
          </SelectTrigger>
          <SelectContent>
            {assertable.map((candidate) => (
              <SelectItem key={candidate.field} value={candidate.field}>
                {candidate.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {takesJsonPath(field) && (
          <>
            <span className="text-sm text-muted-foreground">at</span>
            <JsonPathInput
              value={rule.jsonPath ?? ""}
              onChange={(jsonPath) => onChange(changeRuleJsonPath({ rule, jsonPath, field }))}
              suggestions={pathSuggestions}
              a11y={a11y("jsonPath")}
            />
          </>
        )}

        {showsMatchMode({ field, rule }) && (
          <>
            <Select
              value={rule.match}
              onValueChange={(value) => {
                const match = RuleMatchModeSchema.safeParse(value);
                if (match.success) onChange(changeRuleMatch({ rule, match: match.data }));
              }}
              onOpenChange={(open) => {
                if (!open) matchA11y.onBlur();
              }}
            >
              <SelectTrigger
                id={matchA11y.id}
                ref={matchA11y.controlRef}
                className={inlineTrigger}
                aria-label="Which values"
                aria-invalid={matchA11y.invalid || undefined}
                aria-describedby={matchA11y.describedBy}
              >
                <SelectValue placeholder="Which values" />
              </SelectTrigger>
              <SelectContent>
                {RuleMatchModeSchema.options.map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {MATCH_MODE_LABELS[mode]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {rule.match === "index" && (
              <Input
                id={indexA11y.id}
                ref={indexA11y.controlRef}
                inputMode="numeric"
                value={rule.index === undefined ? "" : String(rule.index)}
                onChange={(event) => {
                  const text = event.target.value.trim();
                  const parsed = Number(text);
                  const { index: _index, ...rest } = rule;
                  onChange(text === "" || !Number.isInteger(parsed) || parsed < 0 ? rest : { ...rest, index: parsed });
                }}
                onBlur={indexA11y.onBlur}
                aria-label="Item index (0 is the first)"
                aria-invalid={indexA11y.invalid || undefined}
                aria-describedby={indexA11y.describedBy}
                className={cn(inlineInput, "w-16")}
              />
            )}
          </>
        )}

        <Select
          value={rule.operator}
          onValueChange={(value) => {
            const operator = RuleOperatorSchema.safeParse(value);
            if (operator.success) onChange(changeRuleOperator({ rule, operator: operator.data }));
          }}
          onOpenChange={(open) => {
            if (!open) operatorA11y.onBlur();
          }}
        >
          <SelectTrigger
            id={operatorA11y.id}
            ref={operatorA11y.controlRef}
            className={inlineTrigger}
            aria-label="Condition"
            aria-invalid={operatorA11y.invalid || undefined}
            aria-describedby={operatorA11y.describedBy}
          >
            <SelectValue placeholder="Pick a condition" />
          </SelectTrigger>
          <SelectContent>
            {operators.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <RuleValueInput
          rule={rule}
          field={field}
          onChange={(value) => onChange(withValue({ rule, value }))}
          a11y={a11y("value")}
        />

        <span className="flex flex-wrap items-center gap-1.5">
          {!isMember && <SeverityChip severity={severity} />}
          {rule.optional && <span className="text-xs text-muted-foreground">Optional</span>}
          {verdict && <VerdictChip verdict={verdict} stale={stale} />}
        </span>

        <RowButtons frame={frame} noun="rule" canDuplicate={canDuplicate} />
      </div>

      {visibleIssues.length > 0 && (
        <ul className="space-y-0.5">
          {visibleIssues.map((control) => (
            <li key={control} id={issueId(control)} className="text-xs text-destructive">
              {issues.get(control)}
            </li>
          ))}
        </ul>
      )}

      {rule.unreadable && visibleIssues.length === 0 && (
        <p className="text-xs text-muted-foreground">
          The stored rule cannot be shown as it is: {rule.unreadable}.
        </p>
      )}

      {duplicate && visibleIssues.length === 0 && (
        <p className="text-xs text-muted-foreground">Same as an earlier rule here: it adds nothing.</p>
      )}

      {frame.moreOpen && (
        <Panel
          surface="inset"
          id={`${frame.domId}-more`}
          padding="none"
          className="flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2 text-sm"
        >
          {!isMember && (
            <span className="flex items-center gap-2">
              <span className="text-muted-foreground">When this fails, the run is</span>
              <SegmentedControl
                ariaLabel="When this rule fails, the run is"
                size="sm"
                options={SEVERITY_OPTIONS}
                value={severity ?? "unhealthy"}
                onValueChange={(next) => onChange({ ...rule, severity: next })}
              />
            </span>
          )}
          {rule.legacyComparison && (
            <span className="flex basis-full flex-wrap items-center gap-2 text-muted-foreground">
              Made before Checkstack 1.0 and compares as it did then: a missing field counts as empty.
              <Button size="sm" variant="ghost" onClick={() => onChange(withCurrentComparison({ rule }))}>
                Use the current comparison
              </Button>
            </span>
          )}
          <span className="flex items-center gap-2">
            <Toggle
              id={`${frame.domId}-optional`}
              checked={rule.optional ?? false}
              onCheckedChange={(checked) =>
                onChange({ ...withCurrentComparison({ rule }), optional: checked })
              }
            />
            <Label htmlFor={`${frame.domId}-optional`} className="font-normal leading-normal text-muted-foreground">
              Skip when the field is missing
            </Label>
          </span>
          <span className="flex items-center gap-2">
            <Label htmlFor={typeA11y.id} className="font-normal leading-normal text-muted-foreground">
              Compare as
            </Label>
            <Select
              value={rule.expectedType ?? "any"}
              onValueChange={(value) => {
                const parsed = RuleExpectedTypeSchema.safeParse(value);
                if (parsed.success) onChange({ ...withCurrentComparison({ rule }), expectedType: parsed.data });
              }}
              onOpenChange={(open) => {
                if (!open) typeA11y.onBlur();
              }}
            >
              <SelectTrigger
                id={typeA11y.id}
                ref={typeA11y.controlRef}
                className={inlineTrigger}
                aria-invalid={typeA11y.invalid || undefined}
                aria-describedby={typeA11y.describedBy}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RuleExpectedTypeSchema.options.map((type) => (
                  <SelectItem key={type} value={type}>
                    {EXPECTED_TYPE_LABELS[type]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </span>
          {isMember ? (
            <Button type="button" variant="ghost" size="sm" onClick={onMoveOutOfGroup}>
              Move out of group
            </Button>
          ) : (
            groupTargets.length > 0 && (
              <span className="flex items-center gap-2">
                <span className="text-muted-foreground">Move into</span>
                <Select
                  value=""
                  onValueChange={(value) => {
                    const index = Number(value);
                    if (Number.isInteger(index)) onMoveIntoGroup(index);
                  }}
                >
                  <SelectTrigger className={inlineTrigger} aria-label="Move into group">
                    <SelectValue placeholder="Pick a group" />
                  </SelectTrigger>
                  <SelectContent>
                    {groupTargets.map((target) => (
                      <SelectItem key={target.index} value={String(target.index)}>
                        {target.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </span>
            )
          )}
        </Panel>
      )}
    </div>
  );
}
