import * as React from "react";
import { cn, focusRing, touchTargetHeight } from "../utils";

export interface RowButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  /** Mark the row as the current one (the selection fill). */
  selected?: boolean;
}

/**
 * A full-width list row that is ONE button whose content is free-form (a
 * status stripe, pills, figures, a sparkline): the row of a list that opens a
 * drawer or a detail. It owns the row's hover fill, the inset focus ring and
 * the left alignment, so rows built from different content still look and
 * behave alike. Row padding comes from `className`. For a text-only row use
 * `SectionCardRow`; a choice among options is `ListboxOption`; an action menu
 * is `DropdownMenuItem`. Position decorations (an accent stripe) with
 * `absolute` inside; the row is `relative`.
 */
export const RowButton = React.forwardRef<HTMLButtonElement, RowButtonProps>(
  ({ selected = false, className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-current={selected ? "true" : undefined}
      className={cn(
        "group relative flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-foreground transition-colors hover:bg-hover focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50",
        selected && "bg-selection",
        focusRing,
        touchTargetHeight,
        className,
      )}
      {...props}
    />
  ),
);
RowButton.displayName = "RowButton";
