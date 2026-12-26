import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { cn, focusRing, linkClass, touchTarget, touchTargetSmall } from "../utils";

/**
 * Porcelain buttons. `primary` is the ink-filled button and there should be
 * ONE per view (a review rule, not enforceable statically); everything else
 * is a bordered `secondary` or a borderless `ghost`. `destructive` is an
 * outlined red button; the filled red `destructiveSolid` belongs only inside a
 * confirmation dialog. 4px radius, 32px default height, cobalt focus ring.
 * Every size but `inline` gives a finger at least 44 by 44 px; the box of `sm`
 * is 32px of it, the rest is an invisible area around it.
 */
const buttonClasses = cva(
  [
    "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
    // The button's `gap` is the one icon-to-label space: callers' legacy
    // `mr-2` / `ml-2` on a direct child icon must not double it.
    "[&>svg]:!m-0",
    focusRing,
  ],
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:bg-primary/90",
        secondary:
          "border border-border-strong bg-card text-foreground hover:bg-hover",
        ghost: "text-foreground hover:bg-hover",
        destructive:
          "border border-status-down bg-card text-status-down-text hover:bg-hover",
        destructiveSolid:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        link: linkClass,
      },
      size: {
        sm: `h-7 px-2.5 text-xs ${touchTargetSmall}`,
        md: `h-8 px-3 ${touchTarget}`,
        lg: `h-9 px-4 ${touchTarget}`,
        icon: `size-8 ${touchTarget}`,
        // No box of its own: for a link-style button INSIDE a sentence
        // ("... could not be loaded. Retry"). Inherits the font size and wraps
        // with the surrounding text instead of forcing a 32px line. With an
        // icon child it becomes inline-flex so the icon and label align.
        inline:
          "inline h-auto whitespace-normal rounded-sm p-0 text-[length:inherit] align-baseline has-[>svg]:inline-flex",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

/** The look of a {@link Button}. */
export interface ButtonLook {
  variant?: "primary" | "secondary" | "ghost" | "destructive" | "destructiveSolid" | "link";
  size?: "sm" | "md" | "lg" | "icon" | "inline";
}

/**
 * The class names of a {@link Button}, for an element that must look like one
 * but cannot be one.
 */
const buttonVariants = ({
  variant,
  size,
  className,
}: ButtonLook & { className?: string } = {}): string =>
  buttonClasses({ variant, size, className });

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, ButtonLook {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant, size, asChild = false, type = "button", ...props },
    ref
  ) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        type={asChild ? undefined : type}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
