import { createRegisteredContext } from "../utils/registered-context";
import * as React from "react";
import { cn, focusRing, touchTarget } from "../utils";
import { Label } from "./Label";

interface RadioGroupContextValue {
  name: string;
  value: string | undefined;
  disabled: boolean;
  onValueChange: (value: string) => void;
}

const RadioGroupContext = createRegisteredContext<RadioGroupContextValue | undefined>(
  "ui.RadioGroupContext",
);

export interface RadioGroupProps {
  /** The selected item's value. `undefined` = nothing selected. */
  value: string | undefined;
  onValueChange: (value: string) => void;
  /** Accessible name of the group. Required: the group has no visible label of its own. */
  ariaLabel: string;
  /** `vertical` (default) stacks the items; `horizontal` lays them in a wrapping row. */
  orientation?: "vertical" | "horizontal";
  /** Disable every item. */
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * A mutually exclusive choice of two to five plain options (use `Select` for
 * more, `SegmentedControl` for a view switch, `OptionCard` when each option
 * needs a description box). Real native radio inputs under one `name`, so
 * arrow keys move and select, Tab enters the group once, and a form
 * integration reads it like any radio.
 */
export function RadioGroup({
  value,
  onValueChange,
  ariaLabel,
  orientation = "vertical",
  disabled = false,
  className,
  children,
}: RadioGroupProps): React.ReactElement {
  const name = React.useId();
  const context = React.useMemo(
    () => ({ name, value, disabled, onValueChange }),
    [name, value, disabled, onValueChange],
  );
  return (
    <RadioGroupContext.Provider value={context}>
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        aria-orientation={orientation}
        className={cn(
          orientation === "vertical"
            ? "flex flex-col gap-2"
            : "flex flex-wrap gap-x-4 gap-y-2",
          className,
        )}
      >
        {children}
      </div>
    </RadioGroupContext.Provider>
  );
}

export interface RadioGroupItemProps {
  value: string;
  /** DOM id of the radio input (for an external `<label htmlFor>` or a test). Default: generated. */
  id?: string;
  /** The option's visible label. */
  label: React.ReactNode;
  /** A muted line under the label that explains the option. */
  description?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

/** One option of a {@link RadioGroup}: the control, its label and optional description. */
export function RadioGroupItem({
  value,
  id: idProp,
  label,
  description,
  disabled = false,
  className,
}: RadioGroupItemProps): React.ReactElement {
  const group = React.useContext(RadioGroupContext);
  if (!group) throw new Error("RadioGroupItem must be used inside a RadioGroup");
  const generatedId = React.useId();
  const id = idProp ?? generatedId;
  const descriptionId = `${id}-description`;
  const isDisabled = disabled || group.disabled;
  return (
    <div className={cn("flex items-start gap-2", className)}>
      <input
        type="radio"
        id={id}
        name={group.name}
        value={value}
        checked={group.value === value}
        disabled={isDisabled}
        aria-describedby={description ? descriptionId : undefined}
        onChange={() => group.onValueChange(value)}
        className={cn(
          "mt-0.5 size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50",
          // Beside the first line of a label that is 44px tall on touch.
          "[@media(pointer:coarse)]:mt-3.5",
          focusRing,
        )}
      />
      <div className="min-w-0">
        <Label
          htmlFor={id}
          className={cn(
            "cursor-pointer font-normal leading-snug",
            "[@media(pointer:coarse)]:flex [@media(pointer:coarse)]:items-center",
            touchTarget,
            isDisabled && "cursor-not-allowed opacity-50",
          )}
        >
          {label}
        </Label>
        {description && (
          <p id={descriptionId} className="text-xs text-muted-foreground">
            {description}
          </p>
        )}
      </div>
    </div>
  );
}
