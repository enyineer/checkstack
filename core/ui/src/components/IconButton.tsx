import * as React from "react";
import { ActionIcon } from "./ActionIcon";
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

/** Variants that bring their own icon color. */
const COLORED_VARIANTS = new Set<ButtonProps["variant"]>([
  "primary",
  "destructive",
  "destructiveSolid",
  "link",
]);

export interface IconButtonProps
  extends Omit<ButtonProps, "children" | "aria-label" | "size" | "asChild"> {
  /**
   * The button's accessible name AND tooltip. Required: there is no visible
   * text, so a missing label is a button a screen reader cannot name.
   */
  label: string;
  /** The icon (a lucide element). */
  icon: React.ReactNode;
  /** `md` 32px (default), `sm` 24px, `xs` 20px. With a finger every size is 44px. */
  size?: IconButtonSize;
}

/**
 * The ONE icon-only button (dismiss X, close, remove, move up/down, copy).
 * Ghost by default; pass `variant="secondary"` for a bordered one. It is a
 * `Button` underneath, so focus ring, hover, disabled states and the 44px touch
 * target are the kit's. A destructive one has a red icon; for a delete or remove
 * icon use {@link DeleteIconButton}. For icon-only buttons use this, never a raw `<button>` (guard:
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
      className={cn(
        "shrink-0",
        // The muted ink would win over the variant's own color.
        !COLORED_VARIANTS.has(variant) && "text-muted-foreground hover:text-foreground",
        SIZE_CLASS[size],
        className,
      )}
      {...props}
    >
      {icon}
    </Button>
  ),
);
IconButton.displayName = "IconButton";

export type DeleteIconButtonProps = Omit<IconButtonProps, "icon" | "variant">;

/**
 * The ONE delete or remove icon button: always the same bin, always the same
 * color, so "this takes something away" looks alike in every list. `label` says
 * what goes ("Delete Checkout API", "Remove payments from the group").
 */
export const DeleteIconButton = React.forwardRef<HTMLButtonElement, DeleteIconButtonProps>(
  ({ className, ...props }, ref) => (
    <IconButton
      ref={ref}
      icon={<ActionIcon kind="delete" className="" />}
      className={cn("text-status-down-text hover:text-status-down-text", className)}
      {...props}
    />
  ),
);
DeleteIconButton.displayName = "DeleteIconButton";
