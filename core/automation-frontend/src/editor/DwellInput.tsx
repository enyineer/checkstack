import React from "react";
import { AUTOMATION_DURATION_FIELDS, type Duration } from "@checkstack/automation-common";
import { Button, DurationInput, Input } from "@checkstack/ui";
import { fixedDuration, isTemplateDuration, nextFixedDuration } from "./duration-value.logic";

/**
 * The `for:` dwell of a trigger, a state condition or an outcome condition.
 * A fixed dwell is the unit-aware `DurationInput` with the bounds and quick
 * picks of `AUTOMATION_DURATION_FIELDS.dwell`; a `{ template }` dwell (written
 * in YAML or by an agent) stays editable as text instead of being overwritten.
 */
export const DwellInput: React.FC<{
  id?: string;
  value: Duration;
  onChange: (next: Duration) => void;
  disabled?: boolean;
}> = ({ id, value, onChange, disabled }) => {
  if (isTemplateDuration(value)) {
    return (
      <div className="flex items-center gap-2">
        <Input
          id={id}
          className="font-mono text-xs"
          value={value.template}
          onChange={(event) => onChange({ template: event.target.value })}
          placeholder="Template that renders to seconds"
          aria-label="Dwell template (renders to seconds)"
          disabled={disabled}
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => onChange({ minutes: 30 })}
          disabled={disabled}
        >
          Use a fixed duration
        </Button>
      </div>
    );
  }
  return (
    <DurationInput
      id={id}
      {...AUTOMATION_DURATION_FIELDS.dwell}
      value={fixedDuration(value) ?? null}
      onValueChange={(next) => onChange(nextFixedDuration(next))}
      disabled={disabled}
    />
  );
};
