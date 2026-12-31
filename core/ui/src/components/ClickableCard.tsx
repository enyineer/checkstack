import React from "react";
import { cn, focusRing } from "../utils";
import { isOwnControl } from "./ownControl";

export interface ClickableCardProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "onClick" | "role"
> {
  /** What opening the card does (navigate, open a drawer). */
  onActivate: () => void;
  /**
   * The accessible name of the card ("Open Database upgrade"). Required: a
   * focusable card without a name is a stop screen readers cannot describe.
   * It must contain the card's visible title.
   */
  ariaLabel: string;
}

/**
 * A card whose whole surface opens something, made keyboard- and
 * screen-reader-reachable: a named, focusable group (`tabIndex=0`, Enter and
 * Space activate it), and a click or key on a control INSIDE it (a link, a
 * button, a field) keeps that control's own meaning (see `isOwnControl`).
 * It is a `group`, not a `button`, because cards hold their own controls and
 * a button must not contain interactive content. Use it instead of a bare
 * `<div onClick>`. The caller brings the opaque surface classes through
 * `className` like any card.
 */
export const ClickableCard = React.forwardRef<
  HTMLDivElement,
  ClickableCardProps
>(({ onActivate, ariaLabel, className, onKeyDown, children, ...rest }, ref) => (
  // clickable-ok: this IS the sanctioned clickable card: tabIndex 0, a label and Enter/Space below
  <div
    ref={ref}
    role="group"
    tabIndex={0}
    aria-label={ariaLabel}
    className={cn(focusRing, "cursor-pointer", className)}
    onClick={(event) => {
      if (!isOwnControl({ event })) onActivate();
    }}
    onKeyDown={(event) => {
      onKeyDown?.(event);
      if (event.defaultPrevented) return;
      if (event.key !== "Enter" && event.key !== " ") return;
      if (isOwnControl({ event })) return;
      event.preventDefault();
      onActivate();
    }}
    {...rest}
  >
    {children}
  </div>
));
ClickableCard.displayName = "ClickableCard";
