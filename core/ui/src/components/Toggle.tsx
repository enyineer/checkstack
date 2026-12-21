import React from "react";
import { cn, focusRing } from "../utils";

interface ToggleBaseProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * A switch must have an accessible name (final UX critique M12: several
 * switches were announced as just "switch"). Name it with ONE of:
 * - `aria-label`: the name itself;
 * - `aria-labelledby`: the id of the visible text that names it;
 * - `id`, with a `<label htmlFor={id}>` (or `<Label>`) next to it.
 * Omitting all three is a type error.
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
        // Dark theme: the ink-coloured "on" track is about as light as the grey "off"
        // track, so on reads as the brighter grey. A success green separates them.
        checked ? "bg-primary dark:bg-success" : "bg-input",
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
