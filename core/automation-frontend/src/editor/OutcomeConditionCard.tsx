import React from "react";
import type {
  ConditionInput,
  ConditionMatch,
  OutcomeCondition,
} from "@checkstack/automation-common";
import {
  DynamicForm,
  Label,
  SegmentedControl,
  Toggle,
  FormError,
} from "@checkstack/ui";
import { DwellInput } from "./DwellInput";
import { isSubjectTarget } from "@checkstack/automation-common";
import { useAutomationRegistry } from "./registry-context";
import { useFillStepDefaults, useOptionalAutomationDefinition } from "./AutomationDefinitionContext";
import { TargetPicker } from "./target/TargetPicker";
import {
  IF_NO_SUBJECT_OPTIONS,
  MATCH_OPTIONS,
  TARGET_DIMENSION_ORDER,
  heldForControl,
  subjectAvailability,
  subjectConditionSentence,
} from "./outcomes.logic";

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
  const { triggers, outcomes, loading, exampleScope } = useAutomationRegistry();
  const definition = useOptionalAutomationDefinition();
  const availability = React.useMemo(
    () =>
      subjectAvailability({
        definition: definition ?? { triggers: [], conditions: [], actions: [] },
        triggers,
        body: value.outcome,
      }),
    [definition, triggers, value.outcome],
  );
  const subjectChoice = React.useMemo(
    () => ({ available: availability.available, reason: availability.reason }),
    [availability.available, availability.reason],
  );
  const subjectOn = isSubjectTarget(value.outcome.target);
  const catalogued = outcomes.find((outcome) => outcome.qualifiedId === value.outcome.id);
  // Fallback while the catalogue loads (or on an older backend): the
  // outcome's trigger entry.
  const triggerInfo = triggers.find((trigger) => trigger.qualifiedId === value.outcome.id);
  const label =
    catalogued?.conditionLabel ??
    triggerInfo?.outcome?.conditionLabel ??
    catalogued?.label ??
    triggerInfo?.displayName ??
    "Unknown outcome";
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
  const fillStepDefaults = useFillStepDefaults({ typeKey: "id", type: value.outcome.id, config: value.outcome.config ?? {} });
  const patch = (next: Partial<OutcomeCondition["outcome"]>) =>
    onChange({ outcome: { ...value.outcome, ...next } });

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">{label}</p>
      {!loading && !known && (
        <FormError className="text-xs">
          This outcome is not registered on this instance. Its plugin may have
          been removed.
        </FormError>
      )}
      <TargetPicker
        label="Which systems"
        hint="Pick systems, groups or teams; environments narrow the choice."
        value={value.outcome.target}
        onChange={
          disabled
            ? undefined
            : (target) =>
                patch({
                  target: target ?? {},
                  // ifNoSubject only belongs to a condition on this run's system.
                  ...(isSubjectTarget(target ?? undefined) ? {} : { ifNoSubject: undefined }),
                })
        }
        disabled={disabled}
        dimensions={dimensions}
        outcomeId={known ? value.outcome.id : undefined}
        showPreview
        // "This run's system" needs an outcome that accepts systems.
        subject={dimensions.includes("systems") ? subjectChoice : undefined}
        subjectSystems={exampleScope?.subject?.systems}
      />
      {subjectOn && (
        <p className="text-xs" aria-live="polite">
          {subjectConditionSentence({
            condition: value,
            label,
            provision: availability.cardinality,
          })}
        </p>
      )}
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
      {subjectOn && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Label className="text-xs">If the run has no system</Label>
            {disabled ? (
              <span className="text-xs">
                {IF_NO_SUBJECT_OPTIONS.find(
                  (option) => option.value === (value.outcome.ifNoSubject ?? "fail"),
                )?.label}
              </span>
            ) : (
              <SegmentedControl
                size="sm"
                ariaLabel="If the run has no system"
                value={value.outcome.ifNoSubject ?? "fail"}
                onValueChange={(next) =>
                  patch({ ifNoSubject: next === "fail" ? undefined : next })
                }
                options={IF_NO_SUBJECT_OPTIONS.map((option) => ({
                  value: option.value,
                  label: option.label,
                  title: option.description,
                }))}
              />
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {IF_NO_SUBJECT_OPTIONS.find(
              (option) => option.value === (value.outcome.ifNoSubject ?? "fail"),
            )?.description}
          </p>
        </div>
      )}
      {paramsSchema && (
        <fieldset disabled={disabled} className="space-y-1">
          <legend className="text-xs font-medium">Settings</legend>
          <DynamicForm
            schema={paramsSchema}
            value={value.outcome.config ?? {}}
            onValueChange={(next) => patch({ config: next })}
            onDefaultsFilled={fillStepDefaults}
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
            <DwellInput
              value={value.outcome.for}
              onChange={(next) => patch({ for: next })}
              disabled={disabled}
            />
          )}
          {heldFor.unsupported && (
            <FormError className="text-xs">
              This outcome does not know since when it holds, so a minimum
              time cannot be checked. Switch it off to save.
            </FormError>
          )}
        </div>
      )}
    </div>
  );
};
