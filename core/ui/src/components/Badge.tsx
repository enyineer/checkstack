import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn, focusRing } from "../utils";

/**
 * Porcelain badge: a 4px-radius 12px label. `default`/`secondary` are an inset
 * fill with ink text, `outline` a hairline box and `destructive` a hairline
 * box with the down text colour. For anything that is a status use
 * `StatusBadge` (glyph + word), which never reads by colour alone.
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

export interface BadgeProps
  extends Omit<React.HTMLAttributes<HTMLElement>, "children">,
    Omit<VariantProps<typeof badgeVariants>, "mono" | "truncate"> {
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
  /**
   * The element to render. Default `div`; use `span` inside a sentence or a
   * `<p>` (a `div` there is invalid HTML).
   */
  as?: "div" | "span";
}

export function Badge({
  className,
  variant,
  size,
  mono,
  truncate,
  as = "div",
  title,
  children,
  ...props
}: BadgeProps) {
  const Component = as;
  return (
    <Component
      className={cn(badgeVariants({ variant, size, mono, truncate }), className)}
      title={title ?? (truncate && typeof children === "string" ? children : undefined)}
      {...props}
    >
      {truncate ? <span>{children}</span> : children}
    </Component>
  );
}
