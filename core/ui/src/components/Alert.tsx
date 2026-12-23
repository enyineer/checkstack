import { createRegisteredContext } from "../utils/registered-context";
import React from "react";
import { cn } from "../utils";
import type { Tone } from "./tone";

/**
 * The single, shared alert/callout for the platform. One component, one look:
 * Porcelain: a flat opaque surface with a 1px border in the status colour and
 * a coloured icon, driven by `tone`. No gradient, no left stripe, no tinted
 * fill. Body text stays in the foreground so the colour lands on the signal
 * (border + icon), not the whole block. Compose with `AlertIcon` / `AlertContent` / `AlertTitle` /
 * `AlertDescription`.
 */
interface AlertLook {
  /** Border tint. */
  border: string;
  /** Icon chip background + foreground. */
  chip: string;
}

const LOOK_BY_TONE: Record<Tone, AlertLook> = {
  neutral: {
    border: "border-border",
    chip: "text-muted-foreground",
  },
  muted: {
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
  danger: {
    border: "border-status-down",
    chip: "text-status-down-text",
  },
};

/** Carries the active tone down to `AlertIcon` so it can tint its chip. */
const AlertToneContext = createRegisteredContext<Tone>(
  "ui.AlertToneContext",
  "neutral",
);

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  /** What the alert says. Default `neutral`. */
  tone?: Tone;
  children: React.ReactNode;
}

/**
 * The alert lays its children out in a row (icon, body, action). Text placed
 * directly inside `Alert` would become one flex item PER text node and inline
 * element, so a sentence with a link breaks into narrow columns. Every run of
 * direct text and inline elements is therefore gathered into one
 * `AlertContent`; element-only children keep their own layout.
 */
function layoutAlertChildren(children: React.ReactNode): React.ReactNode {
  const items = React.Children.toArray(children);
  const isText = (node: React.ReactNode) =>
    (typeof node === "string" && node.trim() !== "") || typeof node === "number";
  if (!items.some((node) => isText(node))) return children;
  // Leading icons stay outside the body so they keep their own column.
  const isIcon = (node: React.ReactNode) =>
    React.isValidElement(node) &&
    typeof node.type !== "string" &&
    node.type !== React.Fragment;
  const firstText = items.findIndex((node) => isText(node));
  const firstBody = items
    .slice(0, firstText)
    .every((node) => isIcon(node))
    ? firstText
    : 0;
  return (
    <>
      {items.slice(0, firstBody)}
      <AlertContent className="text-sm">{items.slice(firstBody)}</AlertContent>
    </>
  );
}

export const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  ({ className, tone = "neutral", children, ...props }, ref) => {
    const look = LOOK_BY_TONE[tone];
    return (
      <AlertToneContext.Provider value={tone}>
        <div
          ref={ref}
          role="alert"
          className={cn(
            "relative w-full overflow-hidden rounded-lg border bg-card p-[var(--d-pad)]",
            look.border,
            className,
          )}
          {...props}
        >
          {/* `[&>svg]:shrink-0` guards the raw-icon usage (an icon passed as a
              direct child instead of via `AlertIcon`): without it, flex shrinks
              the icon horizontally when the body text is long, squishing it.
              Icons wrapped in `AlertIcon` are already `shrink-0` and unaffected. */}
          <div className="flex items-start gap-3 [&>svg]:shrink-0">
            {layoutAlertChildren(children)}
          </div>
        </div>
      </AlertToneContext.Provider>
    );
  },
);

Alert.displayName = "Alert";

/**
 * Icon slot: renders its child inside a tinted, rounded chip whose color
 * follows the parent `Alert`'s tone.
 */
export const AlertIcon = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, children, ...props }, ref) => {
  const tone = React.useContext(AlertToneContext);
  return (
    <div
      ref={ref}
      className={cn(
        "flex size-5 shrink-0 items-center justify-center",
        LOOK_BY_TONE[tone].chip,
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
