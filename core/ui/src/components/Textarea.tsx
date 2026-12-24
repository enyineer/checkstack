import * as React from "react";
import { cn, focusRing } from "../utils";
import { useFormControlId, useFormControlInvalid } from "./form-control-id";

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, id, "aria-invalid": ariaInvalid, ...props }, ref) => {
    const controlId = useFormControlId(id);
    const rowInvalid = useFormControlInvalid(controlId);
    return (
      <textarea
        id={controlId}
        aria-invalid={ariaInvalid ?? (rowInvalid || undefined)}
        className={cn(
          focusRing, "flex min-h-[80px] w-full rounded border border-input bg-card px-2.5 py-1.5 text-sm placeholder:text-muted-foreground placeholder:italic aria-[invalid=true]:border-destructive disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Textarea.displayName = "Textarea";

export { Textarea };
