import { createRegisteredContext } from "../utils/registered-context";
import * as React from "react";
import { cn, touchTarget } from "../utils";
import { Label } from "./Label";

// eslint-disable-next-line checkstack/porcelain-visual-rules -- a radio is round: that is how people tell it from a checkbox
const CIRCLE = "rounded-full";

interface RadioGroupContextValue {
  name: string;
  value: string | null;
  disabled: boolean;
  onValueChange: (value: string) => void;
}

const RadioGroupContext = createRegisteredContext<RadioGroupContextValue | undefined>(
  "ui.RadioGroupContext",
);

export interface RadioGroupProps<TValue extends string = string> {
  /** The selected item's value. `null` = nothing selected. */
  value: TValue | null;
  onValueChange: (value: TValue) => void;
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
export function RadioGroup<TValue extends string = string>({
  value,
  onValueChange,
  ariaLabel,
  orientation = "vertical",
  disabled = false,
  className,
  children,
}: RadioGroupProps<TValue>): React.ReactElement {
  const name = React.useId();
  const context = React.useMemo(
    (): RadioGroupContextValue => ({
      name,
      value,
      disabled,
      // The items know their values as plain strings; `TValue` is the list the caller renders.
      onValueChange: (next) => onValueChange(next as TValue),
    }),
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
  const selected = group.value === value;
  return (
    <div className={cn("flex items-start gap-2", className)}>
      {/* Built like `Checkbox`: the native radio lies transparent over a drawn
          circle, so both choices look the same in every browser and theme. */}
      <span
        className={cn(
          "relative mt-0.5 inline-flex size-4 shrink-0",
          // Beside the first line of a label that is 44px tall on touch.
          "[@media(pointer:coarse)]:mt-3.5",
        )}
      >
        <input
          type="radio"
          id={id}
          name={group.name}
          value={value}
          checked={selected}
          disabled={isDisabled}
          aria-describedby={description ? descriptionId : undefined}
          onChange={() => group.onValueChange(value)}
          className="peer absolute inset-0 z-10 m-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
        <span
          aria-hidden="true"
          data-radio-circle
          className={cn(
            CIRCLE,
            "flex size-4 items-center justify-center border ring-offset-background transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2",
            isDisabled
              ? "border-border bg-muted"
              : selected
                ? "border-primary bg-primary"
                : "border-input bg-background",
          )}
        >
          {selected && (
            <span
              className={cn(
                CIRCLE,
                "size-1.5",
                isDisabled ? "bg-muted-foreground" : "bg-primary-foreground",
              )}
            />
          )}
        </span>
      </span>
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
