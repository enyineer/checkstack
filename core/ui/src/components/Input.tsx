import * as React from "react";
import { cn, type ControlSize, controlHeightFor, focusRing } from "../utils";
import { useFormControlId, useFormControlInvalid } from "./form-control-id";

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  /**
   * Marks the field as invalid: applies destructive border/ring styling and
   * sets `aria-invalid` for assistive technology. Additive - the default
   * (non-invalid) appearance is unchanged. An explicit `aria-invalid` prop, if
   * provided, still wins.
   */
  invalid?: boolean;
  /**
   * `bare`: no border, background or focus ring, for an input that sits inside
   * its own framed row (the command palette, a combobox search). Use this
   * instead of overriding `border-0` / `ring-0` in `className`: the shared
   * focus ring keeps a 2px offset that still draws a frame when only the ring
   * width is zeroed.
   */
  appearance?: "field" | "bare";
  /**
   * `sm`: the dense control height for toolbars and filter bars. Never set an
   * `h-*` class on a control: every control shares one height so fields line up.
   */
  controlSize?: ControlSize;
  /**
   * A small icon inside the field, before the text (a lock, a magnifier).
   * Never place one by hand over the input with an own `pl-*`: the icon then
   * drifts from the text and is lost when somebody forgets it.
   */
  leadingIcon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, invalid, appearance = "field", controlSize, leadingIcon, "aria-invalid": ariaInvalid, id, ...props }, ref) => {
    const controlId = useFormControlId(id);
    const rowInvalid = useFormControlInvalid(controlId);
    const isInvalid = ariaInvalid ?? invalid ?? (rowInvalid || undefined);
    const input = (
      <input
        id={controlId}
        type={type}
        aria-invalid={isInvalid}
        className={cn(
          "flex w-full text-sm placeholder:text-muted-foreground placeholder:italic disabled:cursor-not-allowed disabled:opacity-50",
          appearance === "bare"
            ? [controlHeightFor({ size: controlSize }), "border-0 bg-transparent px-0 py-1 outline-none"]
            : [focusRing, controlHeightFor({ size: controlSize }), "rounded border border-input bg-card px-2.5 py-1"],
          isInvalid &&
            "border-destructive focus:ring-destructive aria-invalid:border-destructive",
          leadingIcon !== undefined && "pl-8",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
    if (leadingIcon === undefined) return input;
    return (
      <div className="relative w-full min-w-0">
        <span
          aria-hidden="true"
          data-leading-icon=""
          className={cn(
            "pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground [&>svg]:size-4",
            props.disabled && "opacity-50",
          )}
        >
          {leadingIcon}
        </span>
        {input}
      </div>
    );
  },
);
Input.displayName = "Input";
