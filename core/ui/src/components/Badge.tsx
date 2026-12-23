import * as React from "react";
import { cva } from "class-variance-authority";
import { cn, focusRing } from "../utils";

/**
 * Porcelain badge: a 4px-radius 12px label. `default`/`secondary` are an inset
 * fill with ink text, `outline` a hairline box and `destructive` a hairline
 * box with the down text colour. For anything that is a status use
 * `StatusBadge` (glyph + word), which never reads by colour alone.
 * It is a `span`, so it fits into a sentence and a `<p>`.
 */
const badgeVariants = cva(
  ["inline-flex items-center rounded border font-medium transition-colors", focusRing],
  {
    variants: {
      size: {
        md: "px-1.5 py-0.5 text-xs",
        sm: "px-1 py-0 text-xs leading-4",
      },
      mono: { true: "font-mono", false: "" },
      truncate: { true: "max-w-full min-w-0 [&>*]:truncate", false: "" },
      variant: {
        default: "border-transparent bg-inset text-foreground",
        secondary: "border-transparent bg-inset text-foreground",
        destructive: "border-border bg-card text-status-down-text",
        outline: "border-border bg-card text-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "md",
      mono: false,
      truncate: false,
    },
  }
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "secondary" | "destructive" | "outline";
  children?: React.ReactNode;
  /** `md` (default); `sm` has the same 12px text in a tighter box, for tables and tight rows. */
  size?: "md" | "sm";
  /** Set the label in the mono face (ids, versions, hosts, methods). */
  mono?: boolean;
  /**
   * Shrink and ellipsise a long label (the full text becomes the tooltip when
   * `children` is a string and no `title` is given).
   */
  truncate?: boolean;
}

export function Badge({
  className,
  variant,
  size,
  mono,
  truncate,
  title,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(badgeVariants({ variant, size, mono, truncate }), className)}
      title={title ?? (truncate && typeof children === "string" ? children : undefined)}
      {...props}
    >
      {truncate ? <span>{children}</span> : children}
    </span>
  );
}
