import * as React from "react";
import { cn } from "../utils";

export interface LabelProps
  extends React.LabelHTMLAttributes<HTMLLabelElement> {
  /**
   * Renders a required affordance: a visible `*` (token-colored, hidden from
   * assistive tech) plus an `sr-only` "(required)" so the requirement is
   * conveyed to screen readers, not by color alone. Additive - omitting it
   * leaves the label unchanged.
   */
  required?: boolean;
  /**
   * Says "Optional" in muted text after the label. Use it where most fields of
   * a form are required; never write it into the label text itself.
   */
  optional?: boolean;
  /** A small icon before the text. */
  icon?: React.ReactNode;
}

export const Label = React.forwardRef<HTMLLabelElement, LabelProps>(
  ({ className, required, optional, icon, children, ...props }, ref) => (
    <label
      ref={ref}
      className={cn(
        "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground",
        className,
      )}
      {...props}
    >
      {icon !== undefined && (
        <span
          className="mr-1.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center align-text-bottom text-muted-foreground"
          aria-hidden="true"
        >
          {icon}
        </span>
      )}
      {children}
      {required && (
        <>
          <span className="text-destructive ml-0.5" aria-hidden="true">
            *
          </span>
          <span className="sr-only"> (required)</span>
        </>
      )}
      {optional && !required && (
        <span className="ml-1.5 text-xs font-normal text-muted-foreground">Optional</span>
      )}
    </label>
  ),
);
Label.displayName = "Label";
