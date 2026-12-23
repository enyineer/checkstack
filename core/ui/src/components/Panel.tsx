import * as React from "react";
import { cn } from "../utils";

const PADDING_CLASS = {
  none: "",
  sm: "p-2",
  md: "p-3",
  lg: "p-4",
} as const;

const TONE_CLASS = {
  raised: "bg-card text-card-foreground",
  inset: "bg-surface-inset text-foreground",
} as const;

export interface PanelProps extends React.HTMLAttributes<HTMLElement> {
  /**
   * `raised` (default): the card fill, for a box that groups controls or
   * facts. `inset`: the well fill, for read-only content (output, notes).
   */
  surface?: keyof typeof TONE_CLASS;
  /** Inner padding. Default `md` (12px). */
  padding?: keyof typeof PADDING_CLASS;
  /** Render as another element (`section`, `article`, `li`, `dl`). Default `div`. */
  as?: "div" | "section" | "article" | "li" | "ul" | "dl" | "aside";
}

/**
 * A bordered box INSIDE a page, card or dialog: a form fragment, a note, an
 * output well. Radius, border and an OPAQUE fill are decided here once (a
 * bordered box that inherits the page backdrop lets decorative grids bleed
 * through its content). A top-level, titled section is a `SectionCard`, a
 * page-level surface is a `Card`; a box inside those is a `Panel`.
 */
export const Panel = React.forwardRef<HTMLElement, PanelProps>(
  ({ surface = "raised", padding = "md", as = "div", className, ...props }, ref) => {
    const Component = as as React.ElementType;
    return (
      <Component
        ref={ref}
        className={cn(
          "rounded-md border border-border",
          TONE_CLASS[surface],
          PADDING_CLASS[padding],
          className,
        )}
        {...props}
      />
    );
  },
);
Panel.displayName = "Panel";
