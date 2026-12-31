import { createRegisteredContext } from "../utils/registered-context";
import * as React from "react";
import { cn, touchTarget } from "../utils";
import { FieldHelp, type FieldHelpContent } from "./FieldHelp";
import { FormError } from "./FormError";
import { Label } from "./Label";
import { FormControlErrorContext, FormControlIdContext } from "./form-control-id";

/** A row spans four tracks: label line, help, control, error. */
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
  /**
   * The one help text of the field, between label and control: one sentence
   * that says what the field does or what its value means. Anything longer goes
   * into `more`. Never write "optional" here; that is what `optional` is for.
   */
  hint?: React.ReactNode;
  /** Longer help (how it works, an example, a docs link) behind "Learn more". */
  more?: FieldHelpContent;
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
  /** Says "Optional" in muted text after the label. */
  optional?: boolean;
  /** Something small on the right of the label line. */
  action?: React.ReactNode;
  /**
   * The field is a group of controls (a list, a set of cards), so there is no
   * single one the label could focus. The label then names the group.
   */
  group?: boolean;
  /** Label and control on one line (switches). */
  inline?: boolean;
  /** Smaller label for dense editors (panel options). */
  size?: "sm" | "md";
  className?: string;
  children: React.ReactNode;
}

/**
 * One labeled control: a label line (label, star or "Optional"), one sentence
 * of help, the control and its inline error, laid out the same everywhere. The
 * generated forms (`SchemaForm`, `DynamicForm`) draw every field with it too.
 *
 * Inside a `FormGrid` the row spans four grid tracks through CSS subgrid
 * (label line, help, control, error), so rows side by side line their labels,
 * controls and errors up no matter how long a hint is or whether a label has an
 * icon. The label line has a fixed height for the same reason.
 */
export const FormRow: React.FC<FormRowProps> = ({
  label,
  htmlFor,
  labelId,
  hint,
  more,
  error,
  errorId,
  icon,
  required,
  optional,
  action,
  group = false,
  inline = false,
  size = "md",
  className,
  children,
}) => {
  const generatedId = React.useId();
  const controlId = htmlFor ?? generatedId;
  const groupLabelId = group ? (labelId ?? `${controlId}-label`) : undefined;
  const inGrid = React.useContext(FormGridContext);
  // The controls of a group are named one by one, never by the row's id.
  const named =
    group || htmlFor === undefined ? (
      <FormControlIdContext.Provider value={group ? undefined : generatedId}>{children}</FormControlIdContext.Provider>
    ) : (
      children
    );
  const control = (
    <FormControlErrorContext.Provider value={error && !group ? controlId : undefined}>
      {named}
    </FormControlErrorContext.Provider>
  );
  const labelNode = (
    <Label
      id={groupLabelId ?? labelId}
      htmlFor={group ? undefined : controlId}
      required={required}
      optional={optional}
      icon={icon}
      className={cn(size === "sm" && "text-xs")}
    >
      {label}
    </Label>
  );
  const hintNode = (hint !== undefined || more !== undefined) && (
    <p className="mt-0.5 text-xs text-muted-foreground">
      {hint}
      {more !== undefined && (
        <>
          {hint !== undefined && " "}
          <FieldHelp
            help={more}
            subject={label}
            appearance="text"
            // Alone on its line it is no part of a sentence: it gets the full
            // height, or the control right below would take half of the taps.
            className={hint === undefined ? cn(touchTarget, "inline-flex items-center") : undefined}
          />
        </>
      )}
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
        <div className="min-w-0 flex-1">
          {labelNode}
          {hintNode}
          {error && (
            <FormError id={errorId} className="mt-1 text-xs">
              {error}
            </FormError>
          )}
        </div>
        {control}
      </div>
    );
  }
  return (
    <div
      data-form-row=""
      // A jump to the field lands on the group itself.
      {...(group
        ? { role: "group", id: htmlFor, tabIndex: -1, "aria-labelledby": groupLabelId }
        : {})}
      className={cn(
        "group/row grid min-w-0 grid-cols-[minmax(0,1fr)] gap-y-0",
        group && "rounded outline-none",
        inGrid ? cn(FORM_ROW_SPAN, "grid-rows-subgrid") : "grid-rows-[auto_auto_auto_auto]",
        className,
      )}
    >
      <div className={cn("flex min-h-5 items-center gap-2", action !== undefined && "justify-between")}>
        {labelNode}
        {action}
      </div>
      <div>{hintNode}</div>
      <div data-form-control="" className="mt-1.5 min-w-0">
        {control}
      </div>
      <div>
        {error && (
          <FormError id={errorId} className="mt-1 text-xs">
            {error}
          </FormError>
        )}
      </div>
    </div>
  );
};

/**
 * A button after the last field of a row of `FormRow`s (`sm:flex-row
 * sm:items-start`): it stands on the line of the controls, below the height of
 * their labels, without a margin tuned by hand. Under the fields on a phone.
 */
export const FormRowAction: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className, children }) => (
  <div className={className}>
    <div aria-hidden className="hidden min-h-5 sm:block" />
    <div className="sm:mt-1.5">{children}</div>
  </div>
);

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
 * a side-by-side form from a hand-rolled `grid` / `flex` row of labeled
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
 * filters): it sits on the same line as its neighbors' controls instead of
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
      <h4 className="text-xs font-semibold text-muted-foreground">{title}</h4>
      {description !== undefined && (
        <p className="text-xs text-muted-foreground">{description}</p>
      )}
    </div>
    {children}
  </section>
);
