import { createRegisteredContext } from "../utils/registered-context";
import * as React from "react";
import { cn, focusRing } from "../utils";

interface OptionCardContextValue {
  mode: "single" | "multiple" | "action";
  /**
   * Whether a card of THIS group is selected (none: every card is a tab
   * stop). A value that matches no card of the group counts as no selection.
   */
  hasSelection: boolean;
  isSelected: (value: string) => boolean;
  select: (value: string) => void;
  /** A card announces its value so the group knows which cards it holds. */
  register: (value: string) => () => void;
}

const OptionCardContext = createRegisteredContext<OptionCardContextValue | undefined>(
  "ui.OptionCardContext",
);

interface OptionCardGroupBaseProps {
  /** DOM id of the group, so a save bar can jump to it. */
  id?: string;
  /** Accessible name of the group. Required. */
  ariaLabel: string;
  /** Cards per row from the `sm` breakpoint up (always one on a phone). Default 1. */
  columns?: 1 | 2 | 3;
  className?: string;
  children: React.ReactNode;
}

export type OptionCardGroupProps<TValue extends string = string> = OptionCardGroupBaseProps &
  (
    | {
        /**
         * `action`: each card is a one-shot "do this" button (add this
         * widget, add this collector); nothing is ever selected.
         */
        mode: "action";
        onAction: (value: TValue) => void;
      }
    | {
        /** `single` (default): one card is selected (a radio group), none yet while `value` is `null`. */
        mode?: "single";
        value: TValue | null;
        onValueChange: (value: TValue) => void;
      }
    | {
        /** `multiple`: any number of cards are selected (a set of toggle buttons). */
        mode: "multiple";
        value: readonly TValue[];
        onValueChange: (value: TValue[]) => void;
      }
  );

const COLUMNS_CLASS: Record<1 | 2 | 3, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-3",
};

/**
 * Where a roving-focus key press lands, or `undefined` when the key is not a
 * radio-group navigation key. Wraps at both ends. Pure.
 */
export function nextOptionIndex({
  key,
  current,
  count,
}: {
  key: string;
  current: number;
  count: number;
}): number | undefined {
  if (count === 0) return undefined;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown": {
      return (current + 1) % count;
    }
    case "ArrowLeft":
    case "ArrowUp": {
      return (current - 1 + count) % count;
    }
    case "Home": {
      return 0;
    }
    case "End": {
      return count - 1;
    }
    default: {
      return undefined;
    }
  }
}

function optionCardContext({
  props,
  registered,
  register,
}: {
  props: OptionCardGroupProps;
  registered: ReadonlySet<string>;
  register: OptionCardContextValue["register"];
}): OptionCardContextValue {
  if (props.mode === "action") {
    const { onAction } = props;
    return {
      mode: "action",
      hasSelection: false,
      isSelected: () => false,
      select: onAction,
      register,
    };
  }
  if (props.mode === "multiple") {
    const { value: selected, onValueChange } = props;
    return {
      mode: "multiple",
      hasSelection: selected.some((value) => registered.has(value)),
      register,
      isSelected: (value) => selected.includes(value),
      select: (value) =>
        onValueChange(
          selected.includes(value)
            ? selected.filter((entry) => entry !== value)
            : [...selected, value],
        ),
    };
  }
  const { value, onValueChange } = props;
  return {
    mode: "single",
    hasSelection: value !== null && registered.has(value),
    register,
    isSelected: (candidate) => candidate === value,
    select: onValueChange,
  };
}


/**
 * A group of selectable cards: pick a provider, a visibility level, a
 * template. `single` mode is a radio group (`role="radiogroup"`, roving
 * focus, arrow keys select); `multiple` mode is a set of independent toggle
 * buttons (`aria-pressed`); `action` mode is a set of one-shot buttons that
 * run `onAction(value)` and never hold a selection. Selected = ink border + selection fill, in every
 * place, so a choice reads the same on every page.
 */
export function OptionCardGroup<TValue extends string = string>(
  props: OptionCardGroupProps<TValue>,
): React.ReactElement {
  const { id, ariaLabel, columns = 1, className, children } = props;
  const groupRef = React.useRef<HTMLDivElement>(null);
  const mode = props.mode ?? "single";

  const [registered, setRegistered] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const register = React.useCallback((value: string) => {
    setRegistered((current) => new Set(current).add(value));
    return () =>
      setRegistered((current) => {
        const next = new Set(current);
        next.delete(value);
        return next;
      });
  }, []);
  // The cards know their values as plain strings; the caller's `TValue` is the list it renders.
  const context = optionCardContext({
    props: props as unknown as OptionCardGroupProps,
    registered,
    register,
  });

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (mode !== "single") return;
    const cards = [
      ...(groupRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="radio"]:not(:disabled)',
      ) ?? []),
    ];
    const current = cards.indexOf(document.activeElement as HTMLButtonElement);
    if (current === -1) return;
    const next = nextOptionIndex({ key: event.key, current, count: cards.length });
    if (next === undefined) return;
    event.preventDefault();
    cards[next]?.focus();
    cards[next]?.click();
  };

  return (
    <OptionCardContext.Provider value={context}>
      <div
        ref={groupRef}
        id={id}
        role={mode === "single" ? "radiogroup" : "group"}
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
        className={cn("grid gap-2", COLUMNS_CLASS[columns], className)}
      >
        {children}
      </div>
    </OptionCardContext.Provider>
  );
}

export interface OptionCardProps {
  value: string;
  /** The option's name. */
  title: React.ReactNode;
  /** What choosing it means, in a muted line. */
  description?: React.ReactNode;
  /**
   * How the description is exposed. `name` (default): visible, part of the
   * card's accessible name. `description`: visible, but only the title names
   * the card and the description is its accessible description
   * (`aria-describedby`). `tooltip`: not shown on the card; it is the card's
   * tooltip and accessible description (a compact chip that explains itself on
   * hover and to a screen reader).
   */
  descriptionAs?: "name" | "description" | "tooltip";
  /** A leading icon. */
  icon?: React.ReactNode;
  /** A trailing badge ("Recommended", "Active"). */
  badge?: React.ReactNode;
  disabled?: boolean;
  /** Why the card is disabled; shown as its tooltip. */
  disabledReason?: string;
  className?: string;
}

/** One card of an {@link OptionCardGroup}. */
export function OptionCard({
  value,
  title,
  description,
  descriptionAs = "name",
  icon,
  badge,
  disabled = false,
  disabledReason,
  className,
}: OptionCardProps): React.ReactElement {
  const group = React.useContext(OptionCardContext);
  if (!group) throw new Error("OptionCard must be used inside an OptionCardGroup");
  const { register } = group;
  React.useEffect(() => register(value), [register, value]);
  const titleId = React.useId();
  const descriptionId = React.useId();
  const described = descriptionAs !== "name" && description !== undefined;
  const selected = group.isSelected(value);
  const selectionProps =
    group.mode === "single"
      ? {
          role: "radio" as const,
          "aria-checked": selected,
          // Roving focus: the selected card is the one tab stop.
          tabIndex: selected || !group.hasSelection ? 0 : -1,
        }
      : group.mode === "multiple"
        ? { "aria-pressed": selected }
        : {};
  return (
    <button
      type="button"
      {...selectionProps}
      aria-labelledby={described ? titleId : undefined}
      aria-describedby={described ? descriptionId : undefined}
      disabled={disabled}
      title={
        disabled
          ? disabledReason
          : descriptionAs === "tooltip" && typeof description === "string"
            ? description
            : undefined
      }
      onClick={() => group.select(value)}
      className={cn(
        "flex w-full items-start gap-3 rounded-md border bg-card p-3 text-left transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50",
        focusRing,
        selected ? "border-primary bg-selection" : "border-border",
        className,
      )}
    >
      {icon && (
        <span aria-hidden className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        {/* The badge shares the title's line, so the description keeps the whole width. */}
        <span className="flex items-start justify-between gap-2">
          <span id={titleId} className="block min-w-0 text-sm font-medium text-foreground">
            {title}
          </span>
          {badge && <span className="shrink-0">{badge}</span>}
        </span>
        {description && (
          <span
            id={descriptionId}
            className={
              descriptionAs === "tooltip"
                ? "sr-only"
                : "mt-0.5 block text-xs text-muted-foreground"
            }
          >
            {description}
          </span>
        )}
      </span>
    </button>
  );
}
