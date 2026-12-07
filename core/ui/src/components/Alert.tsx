import React from "react";
import { cn } from "../utils";

/**
 * The single, shared alert/callout for the platform. One component, one look:
 * Porcelain: a flat opaque surface with a 1px border in the status colour and
 * a coloured icon, driven by `variant`. No gradient, no left stripe, no tinted
 * fill. Body text stays in the foreground so the colour lands on the signal
 * (border + icon), not the whole block. Compose with `AlertIcon` / `AlertContent` / `AlertTitle` /
 * `AlertDescription`.
 */
export type AlertVariant = "default" | "info" | "warning" | "success" | "error";

interface AlertTone {
  /** Border tint. */
  border: string;
  /** Icon chip background + foreground. */
  chip: string;
}

const toneByVariant: Record<AlertVariant, AlertTone> = {
  default: {
    border: "border-border",
    chip: "text-muted-foreground",
  },
  info: {
    border: "border-border-strong",
    chip: "text-muted-foreground",
  },
  warning: {
    border: "border-status-degraded",
    chip: "text-status-degraded-text",
  },
  success: {
    border: "border-status-up",
    chip: "text-status-up-text",
  },
  error: {
    border: "border-status-down",
    chip: "text-status-down-text",
  },
};

/** Carries the active variant down to `AlertIcon` so it can tint its chip. */
const AlertVariantContext = React.createContext<AlertVariant>("default");

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  children: React.ReactNode;
}

export const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  ({ className, variant = "default", children, ...props }, ref) => {
    const tone = toneByVariant[variant];
    return (
      <AlertVariantContext.Provider value={variant}>
        <div
          ref={ref}
          role="alert"
          className={cn(
            "relative w-full overflow-hidden rounded-[var(--d-card-r)] border bg-card p-[var(--d-pad)]",
            tone.border,
            className,
          )}
          {...props}
        >
          {/* `[&>svg]:shrink-0` guards the raw-icon usage (an icon passed as a
              direct child instead of via `AlertIcon`): without it, flex shrinks
              the icon horizontally when the body text is long, squishing it.
              Icons wrapped in `AlertIcon` are already `shrink-0` and unaffected. */}
          <div className="flex items-start gap-3 [&>svg]:shrink-0">
            {children}
          </div>
        </div>
      </AlertVariantContext.Provider>
    );
  },
);

Alert.displayName = "Alert";

/**
 * Icon slot: renders its child inside a tinted, rounded chip whose color
 * follows the parent `Alert`'s variant.
 */
export const AlertIcon = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, children, ...props }, ref) => {
  const variant = React.useContext(AlertVariantContext);
  return (
    <div
      ref={ref}
      className={cn(
        "flex size-5 shrink-0 items-center justify-center",
        toneByVariant[variant].chip,
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
});

AlertIcon.displayName = "AlertIcon";

export const AlertContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("min-w-0 flex-1 space-y-1 self-center", className)}
    {...props}
  />
));

AlertContent.displayName = "AlertContent";

export const AlertTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h5
    ref={ref}
    className={cn(
      "text-sm font-semibold leading-tight text-foreground",
      className,
    )}
    {...props}
  />
));

AlertTitle.displayName = "AlertTitle";

export const AlertDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("text-sm leading-relaxed text-muted-foreground", className)}
    {...props}
  />
));

AlertDescription.displayName = "AlertDescription";
