import React from "react";
import { cn, focusRing, touchHitArea } from "../utils";

interface ToggleBaseProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * A switch must have an accessible name (final UX critique M12: several
 * switches were announced as just "switch"). Name it with ONE of:
 * - `ariaLabel`: the name itself;
 * - `ariaLabelledBy`: the id of the visible text that names it;
 * - `id`, with a `<label htmlFor={id}>` (or `<Label>`) next to it.
 * Omitting all three is a type error.
 */
export type ToggleProps = ToggleBaseProps &
  (
    | { ariaLabel: string; ariaLabelledBy?: string; id?: string }
    | { ariaLabelledBy: string; ariaLabel?: string; id?: string }
    | { id: string; ariaLabel?: string; ariaLabelledBy?: string }
  );

export const Toggle: React.FC<ToggleProps> = ({
  id,
  checked,
  onCheckedChange,
  disabled = false,
  className,
  ariaLabel,
  ariaLabelledBy,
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
        focusRing,
        touchHitArea,
        "inline-flex h-5 w-9 shrink-0 cursor-pointer rounded border-2 border-transparent transition-colors duration-200 ease-in-out disabled:cursor-not-allowed",
        // Cobalt means "selected" in both themes. Never green (green is health),
        // never ink (in the dark theme ink is as light as the gray "off" track).
        checked ? "bg-link" : "bg-input",
        // Off is a filled gray track. One that cannot be moved is only an
        // outline, so the two never look alike; the thumb still says on or off.
        "disabled:border-border-strong disabled:bg-surface-inset",
        className
      )}
    >
      <span
        className={cn(
          "pointer-events-none inline-block h-4 w-4 transform rounded-sm ring-0 transition duration-200 ease-in-out",
          disabled ? (checked ? "bg-link/60" : "bg-input") : "bg-background",
          checked ? "translate-x-4" : "translate-x-0"
        )}
      />
    </button>
  );
};
