import React from "react";
import { Slot, Slottable } from "@radix-ui/react-slot";
import { ArrowLeft } from "lucide-react";
import { cn, focusRing, touchTarget } from "../utils";

export interface BackLinkProps {
  /** The destination to navigate to. Can be a path string or onClick handler. */
  to?: string;
  /** Click handler for navigation. If not provided with 'to', component will render a button. */
  onClick?: () => void;
  /**
   * Render the child element instead of an `<a>` / `<button>` (so a router
   * `Link` navigates without a page reload):
   * `<BackLink asChild><Link to="/systems">Systems</Link></BackLink>`. The
   * child supplies the destination and the label; `BackLink` adds the arrow
   * and the styling. `to` and `onClick` are ignored.
   */
  asChild?: boolean;
  /** The text to display. Defaults to "Back" */
  children?: React.ReactNode;
  /** Optional className for custom styling */
  className?: string;
}

const BASE_CLASSES =
  "inline-flex items-center gap-2 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground";

/**
 * The standardized back navigation link: a muted arrow and label above a
 * page. Use `asChild` with the router's `Link` for in-app navigation; `to`
 * renders a plain anchor (a full page load) and `onClick` a button.
 */
export const BackLink: React.FC<BackLinkProps> = ({
  to,
  onClick,
  asChild = false,
  children = "Back",
  className = "",
}) => {
  const classes = cn(BASE_CLASSES, focusRing, touchTarget, className);

  if (asChild) {
    return (
      <Slot className={classes}>
        <ArrowLeft aria-hidden className="h-4 w-4" />
        <Slottable>{children}</Slottable>
      </Slot>
    );
  }

  // If 'to' is provided, render an anchor-like element that can be wrapped by Link
  // Otherwise render a button with onClick
  if (to) {
    return (
      <a
        href={to}
        onClick={(e) => {
          if (onClick) {
            e.preventDefault();
            onClick();
          }
        }}
        className={classes}
      >
        <ArrowLeft aria-hidden className="h-4 w-4" />
        {children}
      </a>
    );
  }

  return (
    <button type="button" onClick={onClick} className={classes}>
      <ArrowLeft aria-hidden className="h-4 w-4" />
      {children}
    </button>
  );
};
