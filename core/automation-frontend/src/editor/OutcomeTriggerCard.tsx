import React from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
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
} from "@checkstack/ui";
import { TargetPicker } from "./target/TargetPicker";
import { behaviorOptions, type BehaviorOption } from "./outcomes.logic";

export interface OutcomeTriggerCardProps {
  value: Trigger;
  onChange: (next: Trigger) => void;
  info: TriggerInfo;
  outcome: TriggerOutcomeInfo;
  disabled?: boolean;
  optionsResolvers?: Record<string, OptionsResolver>;
  /** Id, filter, dwell and rate, shown under "More options". */
  moreOptions: React.ReactNode;
}

/**
 * The editor of an outcome trigger, read as a sentence:
 * "When [target] -> System becomes unhealthy · Trigger when: Each / First /
 * All", then the outcome's own settings, then "More options" (id, filter,
 * dwell, rate) collapsed unless one of them is set.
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
  // A stored behaviour the outcome does not offer stays visible, so the
  // author sees it and the save validation can explain it.
  const choices: BehaviorOption[] = offered.some((option) => option.value === behavior)
    ? offered
    : [
        ...offered,
        { value: behavior, label: behavior === "first" ? "First" : "All", description: "Not supported by this outcome." },
      ];
  const current = choices.find((option) => option.value === behavior);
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
          value={value.target}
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
            Trigger when
          </Label>
          {disabled ? (
            <span className="text-xs">{current?.label ?? behavior}</span>
          ) : (
            <SegmentedControl
              size="sm"
              ariaLabel="Trigger when"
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
            onChange={(next) => onChange({ ...value, config: next })}
          />
        </fieldset>
      )}
      <div className="rounded-lg border border-border bg-card">
        <button
          type="button"
          aria-expanded={moreOpen}
          aria-controls={`${baseId}-more`}
          onClick={() => setMoreOpen((open) => !open)}
          className="flex w-full items-center gap-1 px-3 py-2 text-left text-xs font-medium"
        >
          {moreOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          More options
          {!moreOpen && hasMore && (
            <span className="ml-1 font-normal text-muted-foreground">(in use)</span>
          )}
        </button>
        {moreOpen && (
          <div id={`${baseId}-more`} className="space-y-3 border-t border-border p-3">
            <p className="text-xs text-muted-foreground">
              The filter runs after the target and outcome checks, on the
              event of the member that changed. Its sample test and Check an
              event use that payload.
            </p>
            {moreOptions}
          </div>
        )}
      </div>
    </div>
  );
};
