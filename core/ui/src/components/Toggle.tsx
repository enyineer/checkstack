import React from "react";
import { cn, focusRing } from "../utils";

interface ToggleBaseProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * A switch always has an accessible name, or a screen reader announces an
 * unnamed "switch" (UX critic M12). The type requires one of:
 * - `aria-label`: the name itself;
 * - `aria-labelledby`: the id of the visible label element;
 * - `id`: the switch id a `<Label htmlFor={id}>` next to it points at.
 */
export type ToggleProps = ToggleBaseProps &
  (
    | { "aria-label": string; "aria-labelledby"?: string; id?: string }
    | { "aria-labelledby": string; "aria-label"?: string; id?: string }
    | { id: string; "aria-label"?: string; "aria-labelledby"?: string }
  );

export const Toggle: React.FC<ToggleProps> = ({
  id,
  checked,
  onCheckedChange,
  disabled = false,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}) => {
  const handleToggle = () => {
    if (!disabled) {
      onCheckedChange(!checked);
    }
  };

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      disabled={disabled}
      onClick={handleToggle}
      className={cn(
        focusRing, "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded border-2 border-transparent transition-colors duration-200 ease-in-out disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-primary" : "bg-input",
        className
      )}
    >
      <span
        className={cn(
          "pointer-events-none inline-block h-4 w-4 transform rounded-sm bg-background ring-0 transition duration-200 ease-in-out",
          checked ? "translate-x-4" : "translate-x-0"
        )}
      />
    </button>
  );
};
