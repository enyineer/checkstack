import * as React from "react";
import { cn } from "../utils";

export interface EmptyHintProps extends React.HTMLAttributes<HTMLParagraphElement> {
  /** A small icon before the text. */
  icon?: React.ReactNode;
}

/**
 * A one-line "nothing here" note INSIDE a form, a card body or a popover
 * ("No headers.", "No matching systems."). It is the compact sibling of
 * `EmptyState`/`ListEmptyState`: use those for a list that IS the page or
 * card; use this for a small part with nothing to show. Render it only for a
 * READY read; a failed or denied read is `QueryErrorState`, never empty.
 */
export function EmptyHint({
  icon,
  className,
  children,
  ...props
}: EmptyHintProps): React.ReactElement {
  return (
    <p
      className={cn("flex items-center gap-1.5 text-sm text-muted-foreground", className)}
      {...props}
    >
      {icon && (
        <span aria-hidden className="shrink-0 [&>svg]:size-4">
          {icon}
        </span>
      )}
      <span className="min-w-0">{children}</span>
    </p>
  );
}
