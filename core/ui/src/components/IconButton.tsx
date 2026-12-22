import * as React from "react";
import { cn } from "../utils";
import { Button, type ButtonProps } from "./Button";

export type IconButtonSize = "md" | "sm" | "xs";

const SIZE_CLASS: Record<IconButtonSize, string> = {
  // 32px: the same box as `Button size="icon"` and a control.
  md: "size-8 [&>svg]:size-4",
  // 24px: a row action, a chip's remove, a dismiss X.
  sm: "size-6 [&>svg]:size-4",
  // 20px: inside a chip or a dense token.
  xs: "size-5 [&>svg]:size-3.5",
};

export interface IconButtonProps
  extends Omit<ButtonProps, "children" | "aria-label" | "size" | "asChild"> {
  /**
   * The button's accessible name AND tooltip. Required: there is no visible
   * text, so a missing label is a button a screen reader cannot name.
   */
  label: string;
  /** The icon (a lucide element). */
  icon: React.ReactNode;
  /** `md` 32px (default), `sm` 24px, `xs` 20px. */
  size?: IconButtonSize;
}

/**
 * The ONE icon-only button (dismiss X, close, remove, move up/down, copy).
 * Ghost by default; pass `variant="secondary"` for a bordered one. It is a
 * `Button` underneath, so focus ring, hover and disabled states are the
 * kit's. For icon-only buttons use this, never a raw `<button>` (guard:
 * `raw-button`).
 */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, icon, size = "md", variant = "ghost", className, ...props }, ref) => (
    <Button
      ref={ref}
      variant={variant}
      size="icon"
      aria-label={label}
      title={label}
      className={cn("shrink-0 text-muted-foreground hover:text-foreground", SIZE_CLASS[size], className)}
      {...props}
    >
      {icon}
    </Button>
  ),
);
IconButton.displayName = "IconButton";
