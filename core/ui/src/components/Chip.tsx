import * as React from "react";
import { Plus, X } from "lucide-react";
import { cn, focusRing, touchHitArea, touchHitHeight, touchTargetTiny } from "../utils";
import type { Tone } from "./tone";
import { statusKindStyles } from "./status/status-styles";

export interface ChipProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "onClick" | "children" | "className" | "title" | "disabled" | "type"
  > {
  children: React.ReactNode;
  /**
   * Show a remove (X) button. Its accessible name is `removeLabel`, default
   * "Remove <children>" when the children are text.
   */
  onRemove?: () => void;
  removeLabel?: string;
  /**
   * Make the chip one button. With `selected` it is a toggle (a filter) and
   * reports `aria-pressed`; WITHOUT `selected` it is a plain button (a
   * popover trigger, a "+ Add" chip) and reports no pressed state. As a
   * `PopoverTrigger asChild` child it also receives Radix's ARIA props.
   */
  onClick?: () => void;
  selected?: boolean;
  /**
   * A status or severity color: the icon reads in the tone and a
   * selected chip takes the tone's border. Words and the icon shape still
   * carry the meaning; color is never the only signal.
   */
  tone?: Tone;
  /** `solid` (default) or the dashed "+ Add" affordance (an add-trigger chip). */
  variant?: "solid" | "dashed";
  /** A leading icon. */
  icon?: React.ReactNode;
  /**
   * An icon after the label, on the same line: the chevron of a chip that opens
   * a menu. Never put an icon into `children`: they are one truncating line of
   * text, so an icon in there drops onto a second, hidden line.
   */
  trailingIcon?: React.ReactNode;
  disabled?: boolean;
  /** Tooltip. */
  title?: string;
  className?: string;
}

const TONE_STYLES: Record<Tone, { text: string; border: string }> = {
  neutral: statusKindStyles.neutral,
  muted: statusKindStyles.nodata,
  success: statusKindStyles.up,
  warning: statusKindStyles.degraded,
  danger: statusKindStyles.down,
  info: { text: "text-info", border: "border-info" },
};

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
export const Chip = React.forwardRef<HTMLButtonElement, ChipProps>(function Chip({
  children,
  onRemove,
  removeLabel,
  onClick,
  selected,
  variant = "solid",
  icon,
  trailingIcon,
  disabled,
  title,
  className,
  tone = "neutral",
  ...rest
}, ref): React.ReactElement {
  const dashed = variant === "dashed";
  const toned = tone !== "neutral";
  const surface = cn(
    BASE,
    dashed
      ? "border-dashed border-border-strong bg-card text-muted-foreground"
      : selected
        ? cn(
            "bg-selection text-foreground",
            toned ? TONE_STYLES[tone].border : "border-primary",
          )
        : "border-border bg-card text-foreground",
  );
  const body = (
    <>
      {dashed && <Plus aria-hidden className="size-3 shrink-0" />}
      {icon && (
        <span
          aria-hidden
          className={cn("shrink-0 [&>svg]:size-3", toned && TONE_STYLES[tone].text)}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 truncate">{children}</span>
      {trailingIcon && (
        <span aria-hidden className="inline-flex shrink-0 text-muted-foreground [&>svg]:size-3">
          {trailingIcon}
        </span>
      )}
    </>
  );
  const removeName =
    removeLabel ?? (typeof children === "string" ? `Remove ${children}` : "Remove");

  if (onClick && !onRemove) {
    return (
      <button
        {...rest}
        ref={ref}
        type="button"
        onClick={onClick}
        disabled={disabled}
        title={title}
        aria-pressed={dashed ? undefined : selected}
        className={cn(
          surface,
          "h-6 px-2 hover:bg-hover disabled:pointer-events-none disabled:opacity-50",
          focusRing,
          touchTargetTiny,
          className,
        )}
      >
        {body}
      </button>
    );
  }

  return (
    <span className={cn(
        surface,
        "h-6 pl-2",
        onRemove ? "pr-0.5 [@media(pointer:coarse)]:my-2.5" : "pr-2",
        className,
      )} title={title}>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-pressed={selected}
          className={cn("inline-flex min-w-0 items-center gap-1 rounded-sm", focusRing, touchHitHeight)}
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
            touchHitArea,
            "[@media(pointer:coarse)]:w-11",
          )}
        >
          <X aria-hidden className="size-3" />
        </button>
      )}
    </span>
  );
});
Chip.displayName = "Chip";
