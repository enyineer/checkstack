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
  ["inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium transition-colors", focusRing],
  {
    variants: {
      variant: {
        default: "border-transparent bg-inset text-foreground",
        secondary: "border-transparent bg-inset text-foreground",
        destructive: "border-border bg-card text-status-down-text",
        outline: "border-border bg-card text-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
