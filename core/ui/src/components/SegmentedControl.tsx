import * as React from "react";
import { cn, controlHeight, focusRing } from "../utils";

/** One option of a {@link SegmentedControl}. */
export interface SegmentedControlOption<TValue extends string> {
  value: TValue;
  label: string;
  /** Optional accessible description (e.g. why an option is disabled). */
  title?: string;
  disabled?: boolean;
}

export interface SegmentedControlProps<TValue extends string> {
  options: readonly SegmentedControlOption<TValue>[];
  value: TValue;
  onValueChange: (value: TValue) => void;
  /** Accessible name of the group, e.g. "Scope". Required: the group has no visible label. */
  ariaLabel: string;
  size?: "sm" | "md";
  className?: string;
}

/**
 * A small set of mutually exclusive choices shown side by side (Porcelain:
 * a bordered group, the selected segment filled ink). Use it for a view or
 * scope switch with two to four options; use `Tabs` for page sections and a
 * `Select` for longer lists. Each segment is a toggle button with
 * `aria-pressed`, so screen readers announce the current choice.
 */
export function SegmentedControl<TValue extends string>({
  options,
  value,
  onValueChange,
  ariaLabel,
  size = "md",
  className,
}: SegmentedControlProps<TValue>): React.ReactElement {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex shrink-0 overflow-hidden rounded border border-border-strong bg-card",
        className,
      )}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            title={option.title}
            disabled={option.disabled}
            onClick={() => {
              if (!selected) onValueChange(option.value);
            }}
            className={cn(
              // font-medium in EVERY state: selection is the ink fill alone.
              // A bolder selected label is wider, so the group's width (and
              // any wrapping header around it) would change with the choice.
              // Guarded by selection-stable-size.test.tsx.
              focusRing, "whitespace-nowrap font-medium transition-colors focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50",
              size === "sm" ? "h-7 px-2.5 text-xs" : cn(controlHeight, "px-3 text-sm"),
              index > 0 && "border-l border-border-strong",
              selected
                ? "bg-primary text-primary-foreground"
                : "text-foreground hover:bg-hover",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
