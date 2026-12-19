import * as React from "react";
import { cn, type ControlSize, controlHeightFor, focusRing } from "../utils";
import { useFormControlId } from "./form-control-id";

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
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, invalid, appearance = "field", controlSize, "aria-invalid": ariaInvalid, id, ...props }, ref) => {
    const isInvalid = ariaInvalid ?? invalid;
    const controlId = useFormControlId(id);
    return (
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
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";
