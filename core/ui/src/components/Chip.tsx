import * as React from "react";
import { Plus, X } from "lucide-react";
import { cn, focusRing } from "../utils";

export interface ChipProps {
  children: React.ReactNode;
  /**
   * Show a remove (X) button. Its accessible name is `removeLabel`, default
   * "Remove <children>" when the children are text.
   */
  onRemove?: () => void;
  removeLabel?: string;
  /** Make the chip a toggle button (a filter): `selected` is its pressed state. */
  onClick?: () => void;
  selected?: boolean;
  /** `solid` (default) or the dashed "+ Add" affordance (an add-trigger chip). */
  variant?: "solid" | "dashed";
  /** A leading icon. */
  icon?: React.ReactNode;
  disabled?: boolean;
  /** Tooltip. */
  title?: string;
  className?: string;
}

const BASE =
  "inline-flex max-w-full items-center gap-1 rounded border text-xs font-medium transition-colors";

/**
 * A removable, toggleable or add-affordance chip: a selected scope, a filter
 * token, a "+ Add team" trigger. It is a hairline-box `Badge` with an
 * interactive tail. Read-only labels are `Badge`; statuses are `StatusBadge`.
 *
 * - `onRemove`: an X after the label (its own button, never nested in another).
 * - `onClick` (+ `selected`): the whole chip is one toggle button.
 * - `variant="dashed"`: the add trigger; pair it with `onClick`.
 */
export function Chip({
  children,
  onRemove,
  removeLabel,
  onClick,
  selected,
  variant = "solid",
  icon,
  disabled,
  title,
  className,
}: ChipProps): React.ReactElement {
  const dashed = variant === "dashed";
  const surface = cn(
    BASE,
    dashed
      ? "border-dashed border-border-strong bg-card text-muted-foreground"
      : selected
        ? "border-primary bg-selection text-foreground"
        : "border-border bg-card text-foreground",
  );
  const body = (
    <>
      {dashed && <Plus aria-hidden className="size-3 shrink-0" />}
      {icon && (
        <span aria-hidden className="shrink-0 [&>svg]:size-3">
          {icon}
        </span>
      )}
      <span className="min-w-0 truncate">{children}</span>
    </>
  );
  const removeName =
    removeLabel ?? (typeof children === "string" ? `Remove ${children}` : "Remove");

  if (onClick && !onRemove) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        title={title}
        aria-pressed={dashed ? undefined : (selected ?? false)}
        className={cn(
          surface,
          "h-6 px-2 hover:bg-hover disabled:pointer-events-none disabled:opacity-50",
          focusRing,
          className,
        )}
      >
        {body}
      </button>
    );
  }

  return (
    <span className={cn(surface, "h-6 pl-2", onRemove ? "pr-0.5" : "pr-2", className)} title={title}>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-pressed={selected ?? false}
          className={cn("inline-flex min-w-0 items-center gap-1 rounded-sm", focusRing)}
        >
          {body}
        </button>
      ) : (
        body
      )}
      {onRemove && (
        <button
          type="button"
          aria-label={removeName}
          title={removeName}
          disabled={disabled}
          onClick={onRemove}
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-50",
            focusRing,
          )}
        >
          <X aria-hidden className="size-3" />
        </button>
      )}
    </span>
  );
}
