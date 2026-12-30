import * as React from "react";
import { cn, controlHeight, focusRing, touchTarget, touchTargetSmall } from "../utils";
import { nextOptionIndex } from "./OptionCard";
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
  /** Optional tooltip (e.g. why an option is disabled). */
  title?: string;
  /**
   * Accessible name of the option when it differs from the short visual
   * label ("Down 1" shown, "Show only down systems" announced).
   */
  ariaLabel?: string;
  disabled?: boolean;
  /** A number after the label (a filter's result count). */
  count?: number;
  /** A small leading icon. */
  icon?: React.ReactNode;
}

interface SegmentedControlBaseProps<TValue extends string> {
  options: readonly SegmentedControlOption<TValue>[];
  /** Accessible name of the group, e.g. "Scope". Required: the group has no visible label. */
  ariaLabel: string;
  size?: "sm" | "md";
  /**
   * Lay the segments out as separate bordered buttons that wrap onto more
   * rows, for many options (a weekday picker, a severity filter on a phone).
   * Never falls back to a dropdown. Default: one joined group.
   */
  wrap?: boolean;
  className?: string;
}

export type SegmentedControlProps<TValue extends string> =
  SegmentedControlBaseProps<TValue> &
    (
      | {
          /** Exactly one segment is always selected (default). */
          mode?: "single";
          value: TValue;
          onValueChange: (value: TValue) => void;
        }
      | {
          /**
           * Clicking the selected segment clears the choice (a filter that
           * can be off). `value` is `null` while nothing is selected.
           */
          mode: "optional";
          value: TValue | null;
          onValueChange: (value: TValue | null) => void;
        }
      | {
          /** Any number of segments are selected (weekdays, severity bands). */
          mode: "multiple";
          value: readonly TValue[];
          onValueChange: (value: TValue[]) => void;
        }
    );

/** The next selection after `clicked`, per mode; `undefined` = no change. Pure. */
export function nextSegmentedSelection<TValue extends string>({
  props,
  clicked,
}: {
  props: SegmentedControlProps<TValue>;
  clicked: TValue;
}): { value: TValue | TValue[] | null } | undefined {
  if (props.mode === "multiple") {
    return {
      value: props.value.includes(clicked)
        ? props.value.filter((entry) => entry !== clicked)
        : [...props.value, clicked],
    };
  }
  if (props.mode === "optional") {
    return { value: props.value === clicked ? null : clicked };
  }
  return props.value === clicked ? undefined : { value: clicked };
}

function isSegmentSelected<TValue extends string>({
  props,
  candidate,
}: {
  props: SegmentedControlProps<TValue>;
  candidate: TValue;
}): boolean {
  return props.mode === "multiple"
    ? props.value.includes(candidate)
    : props.value === candidate;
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
  wrap = false,
}: {
  size: "sm" | "md";
  selected: boolean;
  first: boolean;
  wrap?: boolean;
}): string {
  return cn(
    // font-medium in EVERY state: selection is the ink fill alone.
    // A bolder selected label is wider, so the group's width (and
    // any wrapping header around it) would change with the choice.
    // Guarded by selection-stable-size.test.tsx.
    focusRing,
    // Never narrower than its words: that is how the control notices that it does not fit.
    "shrink-0 whitespace-nowrap font-medium transition-colors focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50",
    size === "sm"
      ? cn(
          "h-7 px-2.5 text-xs",
          touchTargetSmall,
          // Inside the group, the group carries the free space and the border.
          !wrap && "[@media(pointer:coarse)]:my-0 [@media(pointer:coarse)]:min-h-[30px] [@media(pointer:coarse)]:first:rounded-l-[3px] [@media(pointer:coarse)]:last:rounded-r-[3px]",
        )
      : cn(controlHeight, touchTarget, "px-3 text-sm"),
    wrap
      ? "rounded border border-border-strong bg-card"
      : !first && "border-l border-border-strong",
    selected
      ? "bg-primary text-primary-foreground"
      : "text-foreground hover:bg-hover",
  );
}

/**
 * How much room the control asks its parent for, the same as segments and as a
 * dropdown. Beside a sibling in a row, a dropdown that asked for more would get
 * enough room to return to segments, which then would not fit, forever.
 *
 * Its size is its own (`w-fit h-fit`, so no parent stretches it); where it sits
 * is the row's choice. A `self-*` here would pin it to the top of a row whose
 * other controls are centered or at the bottom.
 */
const ROOM_CLASSES = "w-fit h-fit max-w-full min-w-0 justify-self-start";

const GROUP_CLASSES = cn(
  ROOM_CLASSES,
  "inline-flex overflow-hidden rounded border border-border-strong bg-card",
);

/** For a finger the tap area of a small group reaches above and below its 32px box. */
const SMALL_GROUP_TOUCH = "[@media(pointer:coarse)]:my-1.5 [@media(pointer:coarse)]:overflow-visible";

/**
 * A small set of mutually exclusive choices shown side by side (Porcelain:
 * a bordered group, the selected segment filled ink). Use it for a view or
 * scope switch with two to four options; use `Tabs` for page sections and a
 * `Select` for longer lists. The plain single-choice control is a radio
 * group (`role="radiogroup"`, one tab stop, arrow keys move and select);
 * the `multiple` and `optional` modes are groups of toggle buttons
 * with `aria-pressed`.
 *
 * The control is never wider than its container: when the segments do not
 * fit the available width (a phone, a narrow column) the same choice is
 * offered as a dropdown with the same options, accessible name and
 * `onValueChange`, so no option is ever clipped or unreachable.
 */
export function SegmentedControl<TValue extends string>(
  props: SegmentedControlProps<TValue>,
): React.ReactElement {
  const { options, ariaLabel, size = "md", wrap = false, className } = props;
  // Without room, a plain single choice becomes a dropdown. A multi-select or a
  // deselectable filter has no `Select` equivalent: its options wrap instead.
  const isRadio = props.mode === undefined || props.mode === "single";
  const canFallBack = !wrap;
  // A radio group is ONE tab stop: the selected segment (the first when the
  // value matches no option).
  const hasSelectedOption = options.some((option) =>
    isSegmentSelected({ props, candidate: option.value }),
  );
  const value = props.mode === "multiple" ? null : props.value;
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
    if (!root || !canFallBack) return;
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
  }, [fits, optionsKey, size, canFallBack]);

  /**
   * Invisible copy of the segment row at its natural width: how wide the
   * segments WOULD be. It gives the fallback the width the segments ask for,
   * and lets the control return to them once they fit. Clipped to zero height
   * so it never adds to the page's scrollable width.
   */
  const naturalWidth = (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible h-0 overflow-hidden"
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
            <SegmentContent option={option} />
          </button>
        ))}
      </div>
    </div>
  );

  if (!fits && canFallBack && (props.mode === undefined || props.mode === "single")) {
    return (
      <div
        ref={rootRef}
        className={cn(ROOM_CLASSES, className)}
      >
        <Select
          value={value}
          onValueChange={props.onValueChange}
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
        {naturalWidth}
      </div>
    );
  }

  const wrapped = wrap || !fits;
  const group = (
    <div
      ref={wrapped && canFallBack ? undefined : rootRef}
      role={isRadio ? "radiogroup" : "group"}
      aria-label={ariaLabel}
      onKeyDown={(event) => {
        if (!isRadio) return;
        const segments = [
          ...(rootRef.current?.querySelectorAll<HTMLButtonElement>(
            '[role="radio"]:not(:disabled)',
          ) ?? []),
        ];
        const current = segments.indexOf(document.activeElement as HTMLButtonElement);
        if (current === -1) return;
        const next = nextOptionIndex({ key: event.key, current, count: segments.length });
        if (next === undefined) return;
        event.preventDefault();
        segments[next]?.focus();
        segments[next]?.click();
      }}
      className={cn(
        wrapped ? "flex flex-wrap gap-1" : cn(GROUP_CLASSES, size === "sm" && SMALL_GROUP_TOUCH),
        !(wrapped && canFallBack) && className,
      )}
    >
      {options.map((option, index) => {
        const selected = isSegmentSelected({ props, candidate: option.value });
        return (
          <button
            key={option.value}
            type="button"
            {...(isRadio
              ? { role: "radio" as const, "aria-checked": selected, tabIndex: selected || (!hasSelectedOption && index === 0) ? 0 : -1 }
              : { "aria-pressed": selected })}
            aria-label={option.ariaLabel}
            title={option.title}
            disabled={option.disabled}
            onClick={() => {
              const next = nextSegmentedSelection({ props, clicked: option.value });
              if (next) {
                (props.onValueChange as (value: unknown) => void)(next.value);
              }
            }}
            className={segmentClasses({ size, selected, first: index === 0, wrap: wrapped })}
          >
            <SegmentContent option={option} />
          </button>
        );
      })}
    </div>
  );
  if (!wrapped || !canFallBack) return group;
  return (
    <div ref={rootRef} className={cn(ROOM_CLASSES, className)}>
      {group}
      {naturalWidth}
    </div>
  );
}

function SegmentContent({
  option,
}: {
  option: SegmentedControlProps<string>["options"][number];
}) {
  return (
    <>
      {option.icon && (
        <span aria-hidden className="mr-1.5 inline-flex align-middle [&>svg.lucide]:size-3.5">
          {option.icon}
        </span>
      )}
      {option.label}
      {option.count !== undefined && (
        <span className="ml-1.5 tabular-nums opacity-70">{option.count}</span>
      )}
    </>
  );
}
