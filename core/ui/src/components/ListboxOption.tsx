import * as React from "react";
import { Check } from "lucide-react";
import { cn, focusRing, touchTargetHeight } from "../utils";

export interface ListboxOptionProps {
  /** DOM id: the listbox's `aria-activedescendant` points at it. */
  id?: string;
  /** This option is the current value (a check mark, `aria-selected`). */
  selected?: boolean;
  /** This option is the keyboard-highlighted one (arrow keys move it). */
  active?: boolean;
  disabled?: boolean;
  /** Called when the option is chosen: a click, or Enter / Space while focused. */
  onSelect: () => void;
  /** Called when the pointer enters the row (move the keyboard highlight with it). */
  onHover?: () => void;
  /**
   * Focus is managed by an input through `aria-activedescendant` (a combobox
   * or search box): the row is then NOT a tab stop. Default: the row is
   * focusable and operable with Enter / Space on its own.
   */
  managedFocus?: boolean;
  /** A leading icon. */
  icon?: React.ReactNode;
  /** A muted second line. */
  description?: React.ReactNode;
  /** Wrap long text onto more lines instead of truncating it with an ellipsis. */
  multiline?: boolean;
  /** Content at the far end of the row (a shortcut hint, a badge, a status). */
  trailing?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * One row of a popover list (`role="option"`; put it inside an element with
 * `role="listbox"`). It is a real, keyboard-operable row: focusable, chosen
 * with a click or Enter / Space. In an input-driven combobox, set
 * `managedFocus`: focus then stays in the input, the highlighted row is
 * exposed with `aria-activedescendant`, and the row is not a tab stop. Either
 * way, mouse down is default-prevented so pressing a row never blurs the input
 * and closes the list before the click lands. A menu of ACTIONS is
 * `DropdownMenuItem`; a choice among fixed options is a `Select`.
 */
export function ListboxOption({
  id,
  selected = false,
  active = false,
  disabled = false,
  onSelect,
  onHover,
  managedFocus = false,
  icon,
  description,
  trailing,
  multiline = false,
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
      tabIndex={managedFocus || disabled ? -1 : 0}
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={onHover}
      onClick={() => {
        if (!disabled) onSelect();
      }}
      onKeyDown={(event) => {
        if (disabled || event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-foreground",
        active ? "bg-hover" : "hover:bg-hover",
        disabled && "pointer-events-none cursor-not-allowed opacity-50",
        focusRing,
        touchTargetHeight,
        className,
      )}
    >
      {icon && (
        <span aria-hidden className="shrink-0 text-muted-foreground [&>svg]:size-4">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={cn("block", multiline ? "break-words" : "truncate")}>{children}</span>
        {description && (
          <span className={cn("block text-xs font-normal text-muted-foreground", multiline ? "break-words" : "truncate")}>{description}</span>
        )}
      </span>
      {trailing && <span className="shrink-0">{trailing}</span>}
      {selected && <Check aria-hidden className="size-4 shrink-0 text-foreground" />}
    </div>
  );
}
