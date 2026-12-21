import * as React from "react";
import { cn, controlHeight, focusRing } from "../utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./Select";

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
 * Extra pixels the segments must have to spare before a control that fell
 * back to a dropdown returns to segments. Switching modes changes the width
 * the control occupies, which re-triggers the resize observer; without this
 * margin a control sitting exactly on the boundary would flip back and forth.
 */
const FIT_HYSTERESIS_PX = 4;

/**
 * Whether the segment row fits in the width available to it. A control that
 * already fits keeps fitting until the content is actually wider than its
 * container; one that fell back to a dropdown only returns once the content
 * fits with `hysteresis` pixels to spare. Pure.
 */
export function segmentedFits({
  contentWidth,
  containerWidth,
  hysteresis = 0,
  wasFitting = true,
}: {
  contentWidth: number;
  containerWidth: number;
  hysteresis?: number;
  wasFitting?: boolean;
}): boolean {
  return wasFitting
    ? contentWidth <= containerWidth
    : contentWidth + hysteresis <= containerWidth;
}

function segmentClasses({
  size,
  selected,
  first,
}: {
  size: "sm" | "md";
  selected: boolean;
  first: boolean;
}): string {
  return cn(
    // font-medium in EVERY state: selection is the ink fill alone.
    // A bolder selected label is wider, so the group's width (and
    // any wrapping header around it) would change with the choice.
    // Guarded by selection-stable-size.test.tsx.
    focusRing,
    "whitespace-nowrap font-medium transition-colors focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50",
    size === "sm" ? "h-7 px-2.5 text-xs" : cn(controlHeight, "px-3 text-sm"),
    !first && "border-l border-border-strong",
    selected
      ? "bg-primary text-primary-foreground"
      : "text-foreground hover:bg-hover",
  );
}

const GROUP_CLASSES =
  "inline-flex w-fit max-w-full min-w-0 self-start justify-self-start overflow-hidden rounded border border-border-strong bg-card";

/**
 * A small set of mutually exclusive choices shown side by side (Porcelain:
 * a bordered group, the selected segment filled ink). Use it for a view or
 * scope switch with two to four options; use `Tabs` for page sections and a
 * `Select` for longer lists. Each segment is a toggle button with
 * `aria-pressed`, so screen readers announce the current choice.
 *
 * The control is never wider than its container: when the segments do not
 * fit the available width (a phone, a narrow column) the same choice is
 * offered as a dropdown with the same options, accessible name and
 * `onValueChange`, so no option is ever clipped or unreachable.
 */
export function SegmentedControl<TValue extends string>({
  options,
  value,
  onValueChange,
  ariaLabel,
  size = "md",
  className,
}: SegmentedControlProps<TValue>): React.ReactElement {
  // Segments until a measurement says otherwise: no flash of a dropdown, and
  // environments without layout (tests, no ResizeObserver) keep segments.
  const [fits, setFits] = React.useState(true);
  const fitsRef = React.useRef(true);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const measureRef = React.useRef<HTMLDivElement>(null);

  // Re-evaluated after every change of what is measured (mode, options, size)
  // and on every resize of the container or the measuring copy.
  const optionsKey = options.map((option) => option.label).join("\u0000");
  React.useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const evaluate = () => {
      // Fitting: the segments are on screen, so the group's own scroll width
      // is the content width (it clips with overflow-hidden). Fallen back:
      // the invisible copy of the row, which lays out at its natural width.
      const content = fitsRef.current ? root : measureRef.current;
      if (!content) return;
      const next = segmentedFits({
        contentWidth: content.scrollWidth,
        containerWidth: root.clientWidth,
        hysteresis: FIT_HYSTERESIS_PX,
        wasFitting: fitsRef.current,
      });
      if (next === fitsRef.current) return;
      fitsRef.current = next;
      setFits(next);
    };
    evaluate();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(evaluate);
    observer.observe(root);
    if (measureRef.current) observer.observe(measureRef.current);
    return () => observer.disconnect();
  }, [fits, optionsKey, size]);

  if (!fits) {
    return (
      <div
        ref={rootRef}
        className={cn("relative w-full max-w-full min-w-0", className)}
      >
        <Select
          value={value}
          onValueChange={(next) => onValueChange(next as TValue)}
        >
          <SelectTrigger
            aria-label={ariaLabel}
            controlSize={size === "sm" ? "sm" : undefined}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                title={option.title}
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {/* Invisible copy of the segment row at its natural width: how wide
            the segments WOULD be, so the control can return to them once they
            fit. Clipped to zero height so it never adds to the page's
            scrollable width. */}
        <div
          aria-hidden="true"
          className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden"
        >
          <div ref={measureRef} inert className={cn(GROUP_CLASSES, "w-max")}>
            {options.map((option, index) => (
              <button
                key={option.value}
                type="button"
                tabIndex={-1}
                className={segmentClasses({
                  size,
                  selected: option.value === value,
                  first: index === 0,
                })}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={ariaLabel}
      className={cn(GROUP_CLASSES, className)}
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
            className={segmentClasses({ size, selected, first: index === 0 })}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
