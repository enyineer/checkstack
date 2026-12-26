import React from "react";
import { cn } from "../utils";

export interface PageBleedProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Only on a phone (below `md`); from `md` up the block sits in the column. */
  phoneOnly?: boolean;
}

/**
 * A block that runs to both edges of the page column while its content stays
 * in line with the rest: a sticky action bar, a full-width band. It takes the
 * width of the gutter from the shell (`--page-gutter`), so it can never be
 * wider than the page. Never write a negative margin for this by hand: the
 * gutter is not the same on every screen, and the page scrolls sideways.
 */
export const PageBleed = React.forwardRef<HTMLDivElement, PageBleedProps>(
  ({ phoneOnly = false, className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "-mx-[var(--page-gutter,0px)] px-[var(--page-gutter,0px)]",
        phoneOnly && "md:mx-0 md:px-0",
        className,
      )}
      {...props}
    />
  ),
);
PageBleed.displayName = "PageBleed";
