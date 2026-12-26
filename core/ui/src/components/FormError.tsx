import * as React from "react";
import { cn } from "../utils";

export interface FormErrorProps
  extends React.HTMLAttributes<HTMLParagraphElement> {
  /**
   * The error message to display. When falsy, nothing is rendered so callers
   * can pass a possibly-undefined error without a surrounding conditional.
   */
  children?: React.ReactNode;
  /**
   * Announce the message to assistive tech (`role="alert"`). Default true:
   * right for a validation message that appears after an action. Pass `false`
   * for an error VALUE that is just content, e.g. a failed row's message in a
   * table cell, which would otherwise announce every row on render.
   */
  live?: boolean;
}

/**
 * Canonical inline field-error slot for hand-rolled forms. Renders
 * `text-sm text-destructive` with `role="alert"` so assistive tech announces
 * the validation message (`live={false}` renders the same text without the
 * live region, for an error value inside a table cell). Give it an `id` and reference it from the input's
 * `aria-describedby` to wire the field to its error.
 */
export const FormError = React.forwardRef<
  HTMLParagraphElement,
  FormErrorProps
>(({ className, children, live = true, ...props }, ref) => {
  if (!children) return null;
  return (
    <p
      ref={ref}
      role={live ? "alert" : undefined}
      className={cn("text-sm text-destructive", className)}
      {...props}
    >
      {children}
    </p>
  );
});
FormError.displayName = "FormError";
