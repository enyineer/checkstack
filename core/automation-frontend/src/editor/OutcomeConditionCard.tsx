import React from "react";
import type {
  ConditionInput,
  ConditionMatch,
  Duration,
  OutcomeCondition,
} from "@checkstack/automation-common";
import {
  DurationInput,
  DynamicForm,
  Label,
  SegmentedControl,
  Toggle,
  type DurationValue,
} from "@checkstack/ui";
import { useAutomationRegistry } from "./registry-context";
import { TargetPicker } from "./target/TargetPicker";
import { MATCH_OPTIONS, TARGET_DIMENSION_ORDER, heldForControl } from "./outcomes.logic";

export interface OutcomeConditionCardProps {
  value: OutcomeCondition;
  onChange: (next: ConditionInput) => void;
  disabled?: boolean;
}

/**
 * The editor of an outcome condition: "Passes if [Any / All] of [target]
 * <condition label>", the outcome's own settings and an optional minimum
 * time it must have held.
 */
export const OutcomeConditionCard: React.FC<OutcomeConditionCardProps> = ({
  value,
  onChange,
  disabled,
}) => {
  const baseId = React.useId();
  const { triggers, outcomes, loading } = useAutomationRegistry();
  const catalogued = outcomes.find((outcome) => outcome.qualifiedId === value.outcome.id);
  // Fallback while the catalogue loads (or on an older backend): the
  // outcome's trigger entry.
  const triggerInfo = triggers.find((trigger) => trigger.qualifiedId === value.outcome.id);
  const label =
    catalogued?.conditionLabel ??
    triggerInfo?.outcome?.conditionLabel ??
    catalogued?.label ??
    triggerInfo?.displayName ??
    value.outcome.id;
  const paramsSchema = catalogued?.paramsSchema ?? triggerInfo?.configSchema;
  const dimensions =
    catalogued?.targetDimensions ?? triggerInfo?.outcome?.targetDimensions ?? TARGET_DIMENSION_ORDER;
  const known = catalogued !== undefined || triggerInfo !== undefined;
  // A stored `for` stays visible (with a note) even when unsupported, so
  // nothing is dropped silently.
  const heldFor = heldForControl({
    supportsHeldSince: catalogued?.supportsHeldSince ?? triggerInfo?.outcome?.supportsHeldSince,
    hasValue: value.outcome.for !== undefined,
  });
  const match: ConditionMatch = value.outcome.match ?? "any";
  const current = MATCH_OPTIONS.find((option) => option.value === match);
  const patch = (next: Partial<OutcomeCondition["outcome"]>) =>
    onChange({ outcome: { ...value.outcome, ...next } });

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">{label}</p>
      {!loading && !known && (
        <p className="text-xs text-destructive">
          Outcome <code className="font-mono">{value.outcome.id}</code> is not
          registered on this instance.
        </p>
      )}
      <TargetPicker
        label="Which systems"
        hint="Pick systems, groups or teams; environments narrow the choice."
        value={value.outcome.target}
        onChange={disabled ? undefined : (target) => patch({ target: target ?? {} })}
        disabled={disabled}
        dimensions={dimensions}
        outcomeId={known ? value.outcome.id : undefined}
        showPreview
      />
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Label className="text-xs">Passes if</Label>
          {disabled ? (
            <span className="text-xs">{current?.label}</span>
          ) : (
            <SegmentedControl
              size="sm"
              ariaLabel="Passes if"
              value={match}
              onValueChange={(next) => patch({ match: next })}
              options={MATCH_OPTIONS.map((option) => ({
                value: option.value,
                label: option.label,
                title: option.description,
              }))}
            />
          )}
          <span className="text-xs text-muted-foreground">of them: {label}</span>
        </div>
        {current && <p className="text-xs text-muted-foreground">{current.description}</p>}
      </div>
      {paramsSchema && (
        <fieldset disabled={disabled} className="space-y-1">
          <legend className="text-xs font-medium">Settings</legend>
          <DynamicForm
            schema={paramsSchema}
            value={value.outcome.config ?? {}}
            onChange={(next) => patch({ config: next })}
          />
        </fieldset>
      )}
      {heldFor.visible && (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Toggle
              id={`${baseId}-for`}
              checked={value.outcome.for !== undefined}
              onCheckedChange={(checked) =>
                patch({ for: checked ? { minutes: 10 } : undefined })
              }
              // Unsupported: it can only be switched off.
              disabled={disabled || (!heldFor.canEnable && value.outcome.for === undefined)}
            />
            <Label htmlFor={`${baseId}-for`} className="text-xs">
              Must have held for at least
            </Label>
          </div>
          {value.outcome.for !== undefined && (
            <DurationInput
              value={value.outcome.for as DurationValue}
              onChange={(next) => patch({ for: (next as Duration | undefined) ?? undefined })}
              disabled={disabled}
            />
          )}
          {heldFor.unsupported && (
            <p className="text-xs text-destructive">
              This outcome does not know since when it holds, so a minimum
              time cannot be checked. Switch it off to save.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
