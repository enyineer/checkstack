import React, { useEffect, useMemo } from "react";
import {
  Button,
  Checkbox,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import {
  RuleOperatorSchema,
  type AssertableFieldDto,
  type RuleSeverity,
} from "@checkstack/common";
import { Layers, Plus, X } from "lucide-react";
import {
  assertionsAreValid,
  changeRuleField,
  changeRuleOperator,
  duplicateRuleIndexes,
  findField,
  groupSummary,
  isGroupInput,
  itemKey,
  operatorOptionsForField,
  seedRule,
  takesJsonPath,
  validateRuleDraft,
  valueInputKind,
  type AssertionItemInput,
  type GroupInput,
  type RuleInput,
} from "./assertion-builder.logic";

interface AssertionBuilderProps {
  /** The collector's assertable fields (`collector.result.assertable`). */
  assertable: ReadonlyArray<AssertableFieldDto>;
  /** The collector entry's assertion set (rules and groups). */
  assertions: AssertionItemInput[];
  onChange: (assertions: AssertionItemInput[]) => void;
  /**
   * Reports whether every rule is complete/savable. Incomplete rows block the
   * editor's Save via the same validity plumbing as the collector config form.
   */
  onValidChange?: (isValid: boolean) => void;
}

const inlineTrigger = "h-8 w-auto min-w-28 gap-1 text-sm";
const inlineInput = "h-8 text-sm";

const SEVERITY_LABEL: Record<RuleSeverity, string> = {
  unhealthy: "Unhealthy",
  degraded: "Degraded",
};

/** A group, read-only: its rules are kept exactly as stored on save. */
const GroupRow: React.FC<{
  group: GroupInput;
  assertable: ReadonlyArray<AssertableFieldDto>;
  onRemove: () => void;
}> = ({ group, assertable, onRemove }) => {
  const summary = groupSummary({ group, assertable });
  return (
    <div className="space-y-1 p-3">
      <div className="flex items-center gap-2 text-sm">
        <Layers className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
        <span className="font-medium">{summary.heading}</span>
        <span className="text-xs text-muted-foreground">
          fails as {SEVERITY_LABEL[group.severity ?? "unhealthy"]}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto h-7 w-7 text-muted-foreground hover:text-destructive"
          onClick={onRemove}
          aria-label="Remove group"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
      <ul className="ml-6 list-disc text-sm text-muted-foreground">
        {group.rules.map((rule, index) => (
          <li key={rule.id ?? `member-${index}`}>{summary.rules[index]}</li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Groups are edited through GitOps or the assistant for now; this one is kept as it is.
      </p>
    </div>
  );
};

const ValueInput: React.FC<{
  rule: RuleInput;
  field: AssertableFieldDto | undefined;
  onChange: (value: RuleInput["value"]) => void;
}> = ({ rule, field, onChange }) => {
  const kind = valueInputKind({ field, operator: rule.operator });
  switch (kind) {
    case "none": {
      return null;
    }
    case "enum": {
      const labels = field?.enumLabels ?? {};
      return (
        <Select value={rule.value === undefined ? undefined : String(rule.value)} onValueChange={onChange}>
          <SelectTrigger className={inlineTrigger} aria-label="Expected value">
            <SelectValue placeholder="Pick a value…" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(labels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    case "boolean": {
      return (
        <Select
          value={rule.value === undefined ? undefined : String(rule.value)}
          onValueChange={(value) => onChange(value === "true")}
        >
          <SelectTrigger className={inlineTrigger} aria-label="Expected value">
            <SelectValue placeholder="Pick a value…" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="true">true</SelectItem>
            <SelectItem value="false">false</SelectItem>
          </SelectContent>
        </Select>
      );
    }
    case "number": {
      return (
        <>
          <Input
            type="number"
            value={typeof rule.value === "number" || typeof rule.value === "string" ? rule.value : ""}
            onChange={(event) => onChange(event.target.value === "" ? undefined : Number(event.target.value))}
            placeholder="0"
            aria-label="Expected value"
            className={`${inlineInput} w-24`}
          />
          {field?.unit && <span className="text-sm text-muted-foreground">{field.unit}</span>}
        </>
      );
    }
    default: {
      const pattern = rule.operator === "matches" || rule.operator === "notMatches";
      return (
        <Input
          value={rule.value === undefined || rule.value === null ? "" : String(rule.value)}
          onChange={(event) => onChange(event.target.value)}
          placeholder={pattern ? "regex pattern" : "value"}
          aria-label="Expected value"
          className={`${inlineInput} w-36 ${pattern ? "font-mono" : ""}`}
        />
      );
    }
  }
};

/**
 * Assertion builder (model v2): each rule reads as a sentence with inline
 * controls, `[Response time ▾] [is less than ▾] [500] ms`, plus what a failure
 * does (Unhealthy or Degraded) and whether a missing field skips the rule
 * (Optional). Fields, labels, units and enum labels come from the collector's
 * result contract; operators from `operatorsForKind`. Groups (All of / Any of
 * / None of) render read-only and are always kept on save.
 */
export const AssertionBuilder: React.FC<AssertionBuilderProps> = ({
  assertable,
  assertions,
  onChange,
  onValidChange,
}) => {
  const duplicates = useMemo(() => duplicateRuleIndexes({ items: assertions }), [assertions]);
  const allValid = useMemo(
    () => assertionsAreValid({ items: assertions, assertable }),
    [assertions, assertable],
  );
  useEffect(() => {
    onValidChange?.(allValid);
  }, [allValid, onValidChange]);

  const replace = (index: number, item: AssertionItemInput) => {
    const updated = [...assertions];
    updated[index] = item;
    onChange(updated);
  };
  const remove = (index: number) => onChange(assertions.filter((_, position) => position !== index));
  const add = () => {
    const seeded = seedRule({ assertable, items: assertions });
    if (seeded) onChange([...assertions, seeded]);
  };

  if (assertable.length === 0) {
    return (
      <div className="text-sm text-muted-foreground">
        This check item does not expose any fields to assert on.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {assertions.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          This check item passes as long as the probe succeeds. Add rules to also
          check the result, for example that the status code is 200 or the
          response time stays low.
        </p>
      ) : (
        <div className="divide-y rounded-md border bg-card">
          {assertions.map((item, index) => {
            const key = itemKey({ item, index });
            if (isGroupInput(item)) {
              return (
                <GroupRow key={key} group={item} assertable={assertable} onRemove={() => remove(index)} />
              );
            }
            const rule = item;
            const field = findField({ assertable, field: rule.field });
            const operators = field ? operatorOptionsForField({ field }) : [];
            const issue = validateRuleDraft({ rule, assertable });
            const operatorValid = operators.some((option) => option.value === rule.operator);
            return (
              <div key={key} className="space-y-1.5 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={field ? rule.field : undefined}
                    onValueChange={(value) => {
                      const next = findField({ assertable, field: value });
                      if (next) replace(index, changeRuleField({ rule, field: next }));
                    }}
                  >
                    <SelectTrigger className={inlineTrigger} aria-label="Field">
                      <SelectValue placeholder="Pick a field…" />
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
                      <Input
                        value={rule.jsonPath ?? ""}
                        onChange={(event) => replace(index, { ...rule, jsonPath: event.target.value })}
                        placeholder="$.path.to.value"
                        aria-label="JSONPath expression"
                        className={`${inlineInput} w-44 font-mono`}
                      />
                    </>
                  )}

                  <Select
                    value={operatorValid ? rule.operator : undefined}
                    onValueChange={(value) => {
                      const operator = RuleOperatorSchema.safeParse(value);
                      if (operator.success) replace(index, changeRuleOperator({ rule, operator: operator.data }));
                    }}
                  >
                    <SelectTrigger className={inlineTrigger} aria-label="Condition">
                      <SelectValue placeholder="Pick a condition…" />
                    </SelectTrigger>
                    <SelectContent>
                      {operators.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <ValueInput
                    rule={rule}
                    field={field}
                    onChange={(value) => {
                      const { value: _previous, ...rest } = rule;
                      replace(index, value === undefined ? rest : { ...rest, value });
                    }}
                  />

                  <Button
                    variant="ghost"
                    size="icon"
                    className="ml-auto h-7 w-7 text-muted-foreground hover:text-destructive"
                    onClick={() => remove(index)}
                    aria-label="Remove rule"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="text-muted-foreground">A failure makes the run</span>
                  <Select
                    value={rule.severity ?? "unhealthy"}
                    onValueChange={(value) => replace(index, { ...rule, severity: value === "degraded" ? "degraded" : "unhealthy" })}
                  >
                    <SelectTrigger className="h-7 w-auto min-w-28 gap-1 text-sm" aria-label="Severity">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unhealthy">{SEVERITY_LABEL.unhealthy}</SelectItem>
                      <SelectItem value="degraded">{SEVERITY_LABEL.degraded}</SelectItem>
                    </SelectContent>
                  </Select>
                  <label className="flex items-center gap-1.5 text-muted-foreground">
                    <Checkbox
                      checked={rule.optional ?? false}
                      onCheckedChange={(checked) => replace(index, { ...rule, optional: checked === true })}
                      aria-label="Optional"
                    />
                    Optional (skip when the field is missing)
                  </label>
                </div>

                {issue && <p className="text-xs text-destructive">{issue}</p>}
                {!issue && duplicates.has(index) && (
                  <p className="text-xs text-muted-foreground">
                    Duplicate of an earlier rule: it has no extra effect.
                  </p>
                )}
                {!issue && takesJsonPath(field) && (
                  <p className="text-xs text-muted-foreground">
                    Reads a value out of {field?.label} as JSON, e.g.{" "}
                    <code className="rounded bg-muted px-1">$.data.items[0].status</code>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Button type="button" variant="ghost" size="sm" onClick={add}>
        <Plus className="mr-2 h-4 w-4" />
        Add rule
      </Button>
    </div>
  );
};
