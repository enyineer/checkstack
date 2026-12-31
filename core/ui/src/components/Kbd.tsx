import * as React from "react";
import { cn } from "../utils";

/**
 * A keyboard key cap ("Esc", "Ctrl", "K"). Put ONE key in each `Kbd` and
 * place several side by side for a chord. Use it for every shortcut hint so
 * keys look identical in the palette, help dialogs and tooltips.
 */
export const Kbd = React.forwardRef<
  HTMLElement,
  React.HTMLAttributes<HTMLElement>
>(({ className, ...props }, ref) => (
  <kbd
    ref={ref}
    className={cn(
      "inline-flex min-w-5 items-center justify-center rounded border border-border bg-surface-inset px-1.5 font-mono text-xs leading-5 text-foreground",
      className,
    )}
    {...props}
  />
));
Kbd.displayName = "Kbd";
