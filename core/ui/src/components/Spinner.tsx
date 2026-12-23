import React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import type { IconComponent } from "./primitive-props";

const sizeClasses = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-6 w-6",
} as const;

export interface SpinnerProps
  extends Omit<React.ComponentPropsWithoutRef<IconComponent>, "size" | "className"> {
  /**
   * The icon that spins. Default `Loader2`; pass `RefreshCw` for a refresh
   * button, so the low-power gate lives here and not in each caller.
   */
  icon?: IconComponent;
  /**
   * Visible text after the spinner ("Loading..."): renders a `role="status"`
   * row, replacing the bare "Loading..." paragraph.
   */
  label?: string;
  /**
   * Visual size of the spinner. Defaults to `sm` (`h-4 w-4`), the dominant
   * inline-in-button need.
   */
  size?: keyof typeof sizeClasses;
  className?: string;
}

/**
 * Spinner - a small INLINE loading indicator (e.g. next to button text or in a
 * table cell). For a centered full-block loader, use `LoadingSpinner` instead.
 *
 * The `animate-spin` class is gated INTERNALLY behind
 * `usePerformance().isLowPower`: on low-power devices the icon renders static
 * (no spin), satisfying `.claude/rules/performance.md` so call sites inherit the
 * guard without re-implementing it.
 *
 * Accessibility: decorative by default (`aria-hidden`), for the common case of
 * sitting next to visible text like "Saving...". Pass `aria-label` to announce
 * it on its own; that switches the icon to `role="status"` and drops
 * `aria-hidden`.
 */
export const Spinner: React.FC<SpinnerProps> = ({
  size = "sm",
  className,
  icon: Icon = Loader2,
  label,
  "aria-label": ariaLabel,
  ...props
}) => {
  const { isLowPower } = usePerformance();

  if (label !== undefined) {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground"
      >
        <Icon
          aria-hidden
          className={cn(!isLowPower && "animate-spin", sizeClasses[size], className)}
          {...props}
        />
        {label}
      </span>
    );
  }

  const accessibility =
    ariaLabel === undefined
      ? { "aria-hidden": true }
      : { "aria-label": ariaLabel, role: "status" as const };

  return (
    <Icon
      className={cn(!isLowPower && "animate-spin", sizeClasses[size], className)}
      {...accessibility}
      {...props}
    />
  );
};
