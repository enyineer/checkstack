import React from "react";
import type {
  Trigger,
  TriggerBehavior,
  TriggerInfo,
  TriggerOutcomeInfo,
} from "@checkstack/automation-common";
import {
  DynamicForm,
  Label,
  SegmentedControl,
  type OptionsResolver,
  Card,
  Disclosure,
} from "@checkstack/ui";
import { useFillStepDefaults } from "./AutomationDefinitionContext";
import { TargetPicker } from "./target/TargetPicker";
import { behaviorOptions, type BehaviorOption } from "./outcomes.logic";

export interface OutcomeTriggerCardProps {
  value: Trigger;
  onChange: (next: Trigger) => void;
  info: TriggerInfo;
  outcome: TriggerOutcomeInfo;
  disabled?: boolean;
  optionsResolvers?: Record<string, OptionsResolver>;
  /** Name, condition, duration and rate, shown under "More options". */
  moreOptions: React.ReactNode;
}

/**
 * The editor of an outcome trigger, read as a sentence:
 * "When [target] -> System becomes unhealthy · Start a run for: Each / First /
 * All", then the outcome's own settings, then "More options" (name, condition,
 * duration, rate) collapsed unless one of them is set.
 */
export const OutcomeTriggerCard: React.FC<OutcomeTriggerCardProps> = ({
  value,
  onChange,
  info,
  outcome,
  disabled,
  optionsResolvers,
  moreOptions,
}) => {
  const baseId = React.useId();
  const behavior: TriggerBehavior = value.behavior ?? "each";
  const offered = behaviorOptions(outcome);
  // A stored behavior the outcome does not offer stays visible, so the
  // author sees it and the save validation can explain it.
  const choices: BehaviorOption[] = offered.some((option) => option.value === behavior)
    ? offered
    : [
        ...offered,
        { value: behavior, label: behavior === "first" ? "First" : "All", description: "This trigger cannot do that anymore." },
      ];
  const current = choices.find((option) => option.value === behavior);
  const fillStepDefaults = useFillStepDefaults({ typeKey: "event", type: value.event, config: value.config ?? {} });
  const hasMore =
    value.filter !== undefined || value.for !== undefined || value.window !== undefined;
  const [moreOpen, setMoreOpen] = React.useState(hasMore);

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">When</p>
        <TargetPicker
          label="Which systems"
          hint="Pick systems, groups or teams; environments narrow the choice."
          value={value.target ?? null}
          onChange={
            disabled
              ? undefined
              : (target) => {
                  const { target: _previous, ...rest } = value;
                  onChange(target ? { ...rest, target } : rest);
                }
          }
          disabled={disabled}
          dimensions={outcome.targetDimensions}
          outcomeId={info.qualifiedId}
          showPreview
        />
      </div>
      <p className="text-sm">
        <span aria-hidden="true" className="text-muted-foreground">
          →{" "}
        </span>
        <span className="font-semibold">{info.displayName}</span>
      </p>
      {info.description && info.description !== info.displayName && (
        <p className="text-xs text-muted-foreground">{info.description}</p>
      )}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Label className="text-xs" id={`${baseId}-behavior`}>
            Start a run for
          </Label>
          {disabled ? (
            <span className="text-xs">{current?.label ?? behavior}</span>
          ) : (
            <SegmentedControl
              size="sm"
              ariaLabel="Start a run for"
              value={behavior}
              onValueChange={(next) => {
                const { behavior: _previous, ...rest } = value;
                // `each` is the default; leave it out of the definition.
                onChange(next === "each" ? rest : { ...rest, behavior: next });
              }}
              options={choices.map((option) => ({
                value: option.value,
                label: option.label,
                title: option.description,
              }))}
            />
          )}
        </div>
        {current && <p className="text-xs text-muted-foreground">{current.description}</p>}
      </div>
      {info.configSchema && (
        <fieldset disabled={disabled} className="space-y-1">
          <legend className="text-xs font-medium">Settings</legend>
          <DynamicForm
            schema={info.configSchema}
            optionsResolvers={optionsResolvers}
            value={value.config ?? {}}
            onValueChange={(next) => onChange({ ...value, config: next })}
            onDefaultsFilled={fillStepDefaults}
          />
        </fieldset>
      )}
      <Card>
        <Disclosure
          variant="row"
          label="More options"
          summary={!moreOpen && hasMore ? "(in use)" : undefined}
          open={moreOpen}
          onOpenChange={setMoreOpen}
        >
          <div className="space-y-3 border-t border-border p-3">
            <p className="text-xs text-muted-foreground">
              Limits when this trigger starts a run. The condition below reads
              the event of the system that changed.
            </p>
            {moreOptions}
          </div>
        </Disclosure>
      </Card>
    </div>
  );
};
