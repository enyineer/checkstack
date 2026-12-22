import { createRegisteredContext } from "../utils/registered-context";
import * as React from "react";
import { cn } from "../utils";
import { FormError } from "./FormError";
import { Label } from "./Label";
import { FormControlIdContext } from "./form-control-id";

/** A row spans four tracks: label line, hint, control, help / error. */
const FORM_ROW_SPAN = "row-span-4 mt-4";

const FormGridContext = createRegisteredContext(
  "ui.FormGridContext",
  false,
);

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
  /** Helper text under the control (format, example, consequence). */
  help?: React.ReactNode;
  /** Inline error under the control. */
  error?: string;
  /** DOM id of the label element, for a control group's `aria-labelledby`. */
  labelId?: string;
  /** DOM id of the error text, for the control's `aria-describedby`. */
  errorId?: string;
  /**
   * A small icon before the label text. It sits in a fixed-height label line,
   * so an icon never moves the control below it.
   */
  icon?: React.ReactNode;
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
 *
 * Inside a `FormGrid` the row spans four grid tracks through CSS subgrid
 * (label line, hint, control, help), so rows side by side line their labels,
 * controls and help up no matter how long a hint is or whether a label has an
 * icon. The label line has a fixed height for the same reason.
 */
export const FormRow: React.FC<FormRowProps> = ({
  label,
  htmlFor,
  labelId,
  hint,
  help,
  error,
  errorId,
  icon,
  required,
  inline = false,
  size = "default",
  className,
  children,
}) => {
  const generatedId = React.useId();
  const controlId = htmlFor ?? generatedId;
  const inGrid = React.useContext(FormGridContext);
  const control =
    htmlFor === undefined ? (
      <FormControlIdContext.Provider value={generatedId}>{children}</FormControlIdContext.Provider>
    ) : (
      children
    );
  const labelNode = (
    <Label
      id={labelId}
      htmlFor={controlId}
      required={required}
      className={cn("flex items-center gap-1.5", size === "sm" && "text-xs")}
    >
      {icon !== undefined && (
        <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-muted-foreground" aria-hidden="true">
          {icon}
        </span>
      )}
      <span>{label}</span>
    </Label>
  );
  const hintNode = hint !== undefined && (
    <p className={cn("mt-0.5 text-muted-foreground", size === "sm" ? "text-[11px]" : "text-xs")}>
      {hint}
    </p>
  );
  if (inline) {
    return (
      <div
        data-form-row=""
        className={cn(
          "flex items-center justify-between gap-3",
          inGrid && FORM_ROW_SPAN,
          className,
        )}
      >
        <div>
          {labelNode}
          {hintNode}
        </div>
        {control}
        {error && <FormError id={errorId}>{error}</FormError>}
      </div>
    );
  }
  return (
    <div
      data-form-row=""
      className={cn(
        "grid min-w-0 gap-y-0",
        inGrid ? cn(FORM_ROW_SPAN, "grid-rows-subgrid") : "grid-rows-[auto_auto_auto_auto]",
        className,
      )}
    >
      <div className="flex h-5 items-center">{labelNode}</div>
      <div>{hintNode}</div>
      <div data-form-control="" className="mt-1.5 min-w-0">
        {control}
      </div>
      <div>
        {help !== undefined && (
          <p className="mt-1 text-xs text-muted-foreground">{help}</p>
        )}
        {error && (
          <FormError id={errorId} className="mt-1">
            {error}
          </FormError>
        )}
      </div>
    </div>
  );
};

/**
 * Columns per breakpoint, plus the rule that drops the group spacing from the
 * rows of the FIRST row group (the grid has no gap above its first row). The
 * grid has no row gap on purpose: Chrome keeps a parent's row gap between the
 * tracks of a subgrid, so a gap would also open between a label and its
 * control. Spacing between row groups is a top margin on each row instead.
 */
const COLUMN_CLASSES = {
  1: "grid-cols-1 [&>*:nth-child(1)]:mt-0",
  2: "grid-cols-1 sm:grid-cols-2 [&>*:nth-child(1)]:mt-0 sm:[&>*:nth-child(2)]:mt-0",
  3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 [&>*:nth-child(1)]:mt-0 sm:[&>*:nth-child(2)]:mt-0 lg:[&>*:nth-child(3)]:mt-0",
  4: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 [&>*:nth-child(1)]:mt-0 sm:[&>*:nth-child(2)]:mt-0 lg:[&>*:nth-child(3)]:mt-0 lg:[&>*:nth-child(4)]:mt-0",
} as const;

export interface FormGridProps {
  /** Columns from the `sm` breakpoint up (`lg` for 3 and 4); one column below. */
  columns?: keyof typeof COLUMN_CLASSES;
  className?: string;
  /** `FormRow`s (anything else spans no tracks and is not aligned). */
  children: React.ReactNode;
}

/**
 * A multi-column form layout. Its `FormRow` children share row tracks (CSS
 * subgrid), so labels, controls and help line up across columns. Never build
 * a side-by-side form from a hand-rolled `grid` / `flex` row of labelled
 * controls (guarded by `scripts/check-form-layout.logic.ts`).
 */
export const FormGrid: React.FC<FormGridProps> = ({ columns = 2, className, children }) => (
  <FormGridContext.Provider value>
    <div data-form-grid="" className={cn("grid gap-x-4 gap-y-0", COLUMN_CLASSES[columns], className)}>
      {children}
    </div>
  </FormGridContext.Provider>
);

export interface FormGridActionProps {
  className?: string;
  children: React.ReactNode;
}

/**
 * A non-field control inside a `FormGrid` (a Refresh or Clear button next to
 * filters): it sits on the same line as its neighbours' controls instead of
 * floating at the bottom of the row.
 */
export const FormGridAction: React.FC<FormGridActionProps> = ({ className, children }) => {
  const inGrid = React.useContext(FormGridContext);
  return (
    <div
      className={cn(
        "grid min-w-0 gap-y-0",
        inGrid ? cn(FORM_ROW_SPAN, "grid-rows-subgrid") : "grid-rows-[auto_auto_auto_auto]",
        className,
      )}
    >
      <div className="row-start-3 mt-1.5 flex h-8 items-center gap-2">{children}</div>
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
