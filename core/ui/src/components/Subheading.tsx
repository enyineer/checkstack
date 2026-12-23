import * as React from "react";
import { cn } from "../utils";

export interface SubheadingProps {
  /** The heading element: 2, 3 (default) or 4. Pick the level the outline needs. */
  headingLevel?: 2 | 3 | 4;
  /**
   * `title` (default): `text-sm font-semibold` in ink, a sub-section's name.
   * `label`: `text-xs font-medium` muted, a small group label ("Recurring").
   */
  variant?: "title" | "label";
  /** A small icon before the text. */
  icon?: React.ReactNode;
  /** A number after the text. */
  count?: number;
  /** Right-aligned controls on the heading's row. */
  actions?: React.ReactNode;
  /** DOM id of the heading element (target of an `aria-labelledby`). */
  id?: string;
  /** `-1` makes the heading a programmatic focus target (focus moves here on a step change). */
  tabIndex?: -1 | 0;
  className?: string;
  children: React.ReactNode;
}

/**
 * The ONE sub-section heading inside a card, sheet or page section. It
 * carries NO outer margin: space it with the parent's `space-y-*` / `gap-*`,
 * so the rhythm is decided by the layout and not baked into the heading.
 * Page titles are `PageLayout`'s job and a section's name is
 * `SectionCard`'s `title`; this is for the headings INSIDE them.
 */
export function Subheading({
  headingLevel = 3,
  variant = "title",
  icon,
  count,
  actions,
  id,
  tabIndex,
  className,
  children,
}: SubheadingProps): React.ReactElement {
  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";
  const heading = (
    <Heading
      id={id}
      tabIndex={tabIndex}
      className={cn(
        "flex min-w-0 items-center gap-1.5",
        variant === "title"
          ? "text-sm font-semibold leading-5 text-foreground"
          : "text-xs font-medium text-muted-foreground",
        !actions && className,
      )}
    >
      {icon && (
        <span aria-hidden className="shrink-0 text-muted-foreground [&>svg]:size-4">
          {icon}
        </span>
      )}
      <span className="min-w-0">{children}</span>
      {count !== undefined && (
        <span className="font-normal tabular-nums text-muted-foreground">{count}</span>
      )}
    </Heading>
  );
  if (!actions) return heading;
  return (
    <div className={cn("flex items-center justify-between gap-2", className)}>
      {heading}
      <div className="flex shrink-0 items-center gap-1">{actions}</div>
    </div>
  );
}
