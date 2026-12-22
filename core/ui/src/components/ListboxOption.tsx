import * as React from "react";
import { Check } from "lucide-react";
import { cn } from "../utils";

export interface ListboxOptionProps {
  /** DOM id: the listbox's `aria-activedescendant` points at it. */
  id?: string;
  /** This option is the current value (a check mark, `aria-selected`). */
  selected?: boolean;
  /** This option is the keyboard-highlighted one (arrow keys move it). */
  active?: boolean;
  disabled?: boolean;
  /** Called when the option is chosen (mouse down, so a blur cannot eat it). */
  onSelect: () => void;
  /** A leading icon. */
  icon?: React.ReactNode;
  /** A muted second line. */
  description?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * One row of a popover list that belongs to a combobox or search box
 * (`role="option"`; put it inside an element with `role="listbox"`). Focus
 * stays in the input and the highlighted row is exposed with
 * `aria-activedescendant`, so rows are not tab stops. Selecting on mouse DOWN
 * (with the default prevented) keeps the input from blurring and closing the
 * list before the click lands. A menu of ACTIONS is `DropdownMenuItem`; a
 * choice among fixed options is a `Select`.
 */
export function ListboxOption({
  id,
  selected = false,
  active = false,
  disabled = false,
  onSelect,
  icon,
  description,
  className,
  children,
}: ListboxOptionProps): React.ReactElement {
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      data-active={active || undefined}
      onMouseDown={(event) => {
        event.preventDefault();
        if (!disabled) onSelect();
      }}
      className={cn(
        "flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-foreground",
        active ? "bg-hover" : "hover:bg-hover",
        disabled && "pointer-events-none cursor-not-allowed opacity-50",
        className,
      )}
    >
      {icon && (
        <span aria-hidden className="shrink-0 text-muted-foreground [&>svg]:size-4">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{children}</span>
        {description && (
          <span className="block truncate text-xs text-muted-foreground">{description}</span>
        )}
      </span>
      {selected && <Check aria-hidden className="size-4 shrink-0 text-foreground" />}
    </div>
  );
}
