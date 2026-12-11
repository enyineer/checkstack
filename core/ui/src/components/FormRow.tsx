import * as React from "react";
import { cn } from "../utils";
import { FormError } from "./FormError";
import { Label } from "./Label";
import { FormControlIdContext } from "./form-control-id";

export interface FormRowProps {
  label: string;
  /**
   * DOM id of the control, so the label points at it. When omitted, the row
   * generates one and an `Input` / `Textarea` inside it without its own `id`
   * adopts it, so the label still names the field. Other controls (a select,
   * a segmented control, a toggle) need `htmlFor` + `id`, or their own
   * `aria-label`.
   */
  htmlFor?: string;
  /** Short helper text under the label. */
  hint?: React.ReactNode;
  /** Inline error under the control. */
  error?: string;
  required?: boolean;
  /** Label and control on one line (switches). */
  inline?: boolean;
  /** Smaller label for dense editors (panel options). */
  size?: "default" | "sm";
  className?: string;
  children: React.ReactNode;
}

/**
 * One labelled control in a hand-built form: label, helper text, the control
 * and its inline error, laid out the same everywhere. Use it where a form is
 * not rendered from a schema (`SchemaForm` lays out its own fields).
 */
export const FormRow: React.FC<FormRowProps> = ({
  label,
  htmlFor,
  hint,
  error,
  required,
  inline = false,
  size = "default",
  className,
  children,
}) => {
  const generatedId = React.useId();
  const controlId = htmlFor ?? generatedId;
  return (
    <div
      className={cn(
        inline ? "flex items-center justify-between gap-3" : "space-y-1.5",
        className,
      )}
    >
      <div>
        <Label
          htmlFor={controlId}
          required={required}
          className={size === "sm" ? "text-xs" : undefined}
        >
          {label}
        </Label>
        {hint !== undefined && (
          <p className={cn("text-muted-foreground", size === "sm" ? "text-[11px]" : "text-xs")}>
            {hint}
          </p>
        )}
      </div>
      {htmlFor === undefined ? (
        <FormControlIdContext.Provider value={generatedId}>{children}</FormControlIdContext.Provider>
      ) : (
        children
      )}
      {error && <FormError>{error}</FormError>}
    </div>
  );
};

export interface FieldGroupProps {
  title: string;
  description?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * A titled group of form rows, separated from the next group by a rule. For
 * dense editors such as a dashboard panel's options column.
 */
export const FieldGroup: React.FC<FieldGroupProps> = ({
  title,
  description,
  className,
  children,
}) => (
  <section className={cn("space-y-3 border-b border-border pb-4 last:border-b-0", className)}>
    <div>
      <h4 className="text-[11px] font-semibold text-muted-foreground">{title}</h4>
      {description !== undefined && (
        <p className="text-[11px] text-muted-foreground">{description}</p>
      )}
    </div>
    {children}
  </section>
);
