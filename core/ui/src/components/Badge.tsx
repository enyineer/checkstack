import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../utils";

/**
 * Porcelain badge: a 4px-radius 12px label. `default`/`secondary` are an inset
 * fill with ink text, `outline` a hairline box. The coloured variants
 * (`success`, `warning`, `destructive`, `info`) are deprecated: they render
 * status TEXT colours with no fill - prefer `StatusBadge` (glyph + word) for
 * anything that is a status.
 */
const badgeVariants = cva(
  "inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-transparent bg-inset text-foreground",
        secondary: "border-transparent bg-inset text-foreground",
        destructive: "border-border bg-card text-status-down-text",
        outline: "border-border bg-card text-foreground",
        success: "border-border bg-card text-status-up-text",
        warning: "border-border bg-card text-status-degraded-text",
        info: "border-border bg-card text-muted-foreground",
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
