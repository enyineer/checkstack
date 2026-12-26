import React from "react";
import { ChevronRight } from "lucide-react";
import { cn, focusRing, touchTarget, touchTargetHeight } from "../utils";

export interface UseDisclosureOptions {
  /** Controlled open state. Omit to let the hook own it. */
  open?: boolean;
  /** Initial open state when uncontrolled. Default closed. */
  defaultOpen?: boolean;
  /** Called with the NEXT state on every toggle (controlled or not). */
  onOpenChange?: (open: boolean) => void;
}

export interface UseDisclosureResult {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  /** Spread on the ONE button that opens AND closes the panel. */
  triggerProps: {
    type: "button";
    "aria-expanded": boolean;
    "aria-controls": string;
    onClick: () => void;
  };
  /** Spread on the panel. `hidden` while closed; the id matches `aria-controls`. */
  panelProps: { id: string; hidden: boolean };
}

/**
 * The ONE state machine behind every disclosure (a section that folds, a
 * "more options" toggle, a details row): the trigger reports the REAL state in
 * `aria-expanded`, points at the panel with `aria-controls`, and every click
 * flips the state exactly once, so there is always a path back to closed.
 * Controlled (`open`) or uncontrolled (`defaultOpen`); `onOpenChange` reports
 * both. Hand-written `aria-expanded={true|false}` is rejected by
 * `bun run check:disclosure`.
 */
export function useDisclosure({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
}: UseDisclosureOptions = {}): UseDisclosureResult {
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const panelId = React.useId();
  const latest = React.useRef({ open, onOpenChange, isControlled });
  latest.current = { open, onOpenChange, isControlled };

  const setOpen = React.useCallback((next: boolean) => {
    if (!latest.current.isControlled) setInternalOpen(next);
    latest.current.onOpenChange?.(next);
  }, []);
  const toggle = React.useCallback(
    () => setOpen(!latest.current.open),
    [setOpen],
  );

  return {
    open,
    setOpen,
    toggle,
    triggerProps: {
      type: "button",
      "aria-expanded": open,
      "aria-controls": panelId,
      onClick: toggle,
    },
    panelProps: { id: panelId, hidden: !open },
  };
}

export interface DisclosureProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "title"
> {
  /** The trigger's label. */
  label: React.ReactNode;
  /** A muted run after the label (a count, "2 hidden fields have errors"). */
  summary?: React.ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The trigger cannot be toggled (nothing to show yet). Default false. */
  disabled?: boolean;
  /** Keep the panel children mounted while closed (default: unmounted). */
  keepMounted?: boolean;
  /**
   * `inline` (default): a chevron and label that sit in text flow. `row`: a
   * full-width header row (hover fill, chevron, label, `trailing` at the far
   * end) for a table-row expander or a card header that folds.
   */
  variant?: "inline" | "row";
  /**
   * `row` only: content at the far end of the header row (a count, a status, a
   * time). It sits OUTSIDE the toggle button, so it may hold its own controls.
   */
  trailing?: React.ReactNode;
  /**
   * `row` only: on a phone, `trailing` goes on a line of its own below the
   * label. For rows whose badges would leave the label no room.
   */
  stackTrailing?: boolean;
}

/**
 * A labeled disclosure: a chevron button that opens and closes its panel.
 * Built on {@link useDisclosure}, so `aria-expanded`/`aria-controls` are real
 * and one click is one toggle.
 */
export const Disclosure: React.FC<DisclosureProps> = ({
  label,
  summary,
  open: controlledOpen,
  defaultOpen,
  onOpenChange,
  disabled = false,
  keepMounted = false,
  variant = "inline",
  trailing,
  stackTrailing = false,
  className,
  children,
  ...rest
}) => {
  const { open, triggerProps, panelProps } = useDisclosure({
    open: controlledOpen,
    defaultOpen,
    onOpenChange,
  });
  const chevron = (
    <ChevronRight
      aria-hidden
      className={cn(
        "size-4 shrink-0 text-muted-foreground",
        open && "rotate-90",
      )}
    />
  );
  const hasSummary = summary !== undefined && summary !== null;
  const labelContent = (
    <>
      {chevron}
      {hasSummary ? (
        // The summary stays in one piece: it goes below a long label rather
        // than being squeezed beside it ("1" over "failing").
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5">
          {label}
          <span className="text-xs font-normal text-muted-foreground">
            {summary}
          </span>
        </span>
      ) : (
        label
      )}
    </>
  );
  if (variant === "row") {
    return (
      <div className={className} {...rest}>
        <div
          className={cn(
            "flex items-center gap-2 hover:bg-hover",
            stackTrailing && "flex-wrap gap-y-0 sm:flex-nowrap",
          )}
        >
          <button
            {...triggerProps}
            disabled={disabled}
            className={cn(
              "disabled:cursor-not-allowed disabled:opacity-50 flex min-w-0 flex-1 items-center gap-1.5 px-3 py-2 text-left text-sm font-medium text-foreground focus-visible:ring-inset",
              stackTrailing && "basis-full sm:basis-0",
              focusRing,
              touchTargetHeight,
            )}
          >
            {labelContent}
          </button>
          {trailing !== undefined && trailing !== null && (
            <div
              className={cn(
                "flex shrink-0 items-center gap-2 pr-3 text-xs text-muted-foreground",
                stackTrailing && "w-full flex-wrap pb-2 pl-8 sm:w-auto sm:pb-0 sm:pl-0",
              )}
            >
              {trailing}
            </div>
          )}
        </div>
        <div {...panelProps}>{open || keepMounted ? children : null}</div>
      </div>
    );
  }
  return (
    <div className={className} {...rest}>
      <button
        {...triggerProps}
        disabled={disabled}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-sm text-left disabled:cursor-not-allowed disabled:opacity-50 text-sm font-medium text-foreground",
          focusRing,
          touchTarget,
        )}
      >
        {labelContent}
      </button>
      <div {...panelProps}>{open || keepMounted ? children : null}</div>
    </div>
  );
};
