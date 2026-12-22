import * as React from "react";
import { cn, focusRing } from "../utils";

interface OptionCardContextValue {
  mode: "single" | "toggle";
  /** Whether any card is selected (no selection: every card is a tab stop). */
  hasSelection: boolean;
  isSelected: (value: string) => boolean;
  select: (value: string) => void;
}

const OptionCardContext = React.createContext<OptionCardContextValue | undefined>(
  undefined,
);

interface OptionCardGroupBaseProps {
  /** Accessible name of the group. Required. */
  ariaLabel: string;
  /** Cards per row from the `sm` breakpoint up (always one on a phone). Default 1. */
  columns?: 1 | 2 | 3;
  className?: string;
  children: React.ReactNode;
}

export type OptionCardGroupProps = OptionCardGroupBaseProps &
  (
    | {
        /** `single` (default): exactly one card is selected (a radio group). */
        mode?: "single";
        value: string | null | undefined;
        onValueChange: (value: string) => void;
      }
    | {
        /** `toggle`: any number of cards are selected (a set of toggle buttons). */
        mode: "toggle";
        values: readonly string[];
        onValuesChange: (values: string[]) => void;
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

function optionCardContext(props: OptionCardGroupProps): OptionCardContextValue {
  if (props.mode === "toggle") {
    const { values, onValuesChange } = props;
    return {
      mode: "toggle",
      hasSelection: values.length > 0,
      isSelected: (value) => values.includes(value),
      select: (value) =>
        onValuesChange(
          values.includes(value)
            ? values.filter((entry) => entry !== value)
            : [...values, value],
        ),
    };
  }
  const { value, onValueChange } = props;
  return {
    mode: "single",
    hasSelection: value !== null && value !== undefined,
    isSelected: (candidate) => candidate === value,
    select: onValueChange,
  };
}


/**
 * A group of selectable cards: pick a provider, a visibility level, a
 * template. `single` mode is a radio group (`role="radiogroup"`, roving
 * focus, arrow keys select); `toggle` mode is a set of independent toggle
 * buttons (`aria-pressed`). Selected = ink border + selection fill, in every
 * place, so a choice reads the same on every page.
 */
export function OptionCardGroup(props: OptionCardGroupProps): React.ReactElement {
  const { ariaLabel, columns = 1, className, children } = props;
  const groupRef = React.useRef<HTMLDivElement>(null);
  const mode = props.mode ?? "single";

  const context = optionCardContext(props);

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
  icon,
  badge,
  disabled = false,
  disabledReason,
  className,
}: OptionCardProps): React.ReactElement {
  const group = React.useContext(OptionCardContext);
  if (!group) throw new Error("OptionCard must be used inside an OptionCardGroup");
  const selected = group.isSelected(value);
  const selectionProps =
    group.mode === "single"
      ? {
          role: "radio" as const,
          "aria-checked": selected,
          // Roving focus: the selected card is the one tab stop.
          tabIndex: selected || !group.hasSelection ? 0 : -1,
        }
      : { "aria-pressed": selected };
  return (
    <button
      type="button"
      {...selectionProps}
      disabled={disabled}
      title={disabled ? disabledReason : undefined}
      onClick={() => group.select(value)}
      className={cn(
        "flex w-full items-start gap-3 rounded-md border bg-card p-3 text-left transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50",
        focusRing,
        selected ? "border-primary bg-selection" : "border-border",
        className,
      )}
    >
      {icon && (
        <span aria-hidden className="mt-0.5 shrink-0 text-muted-foreground [&>svg]:size-4">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{title}</span>
        {description && (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {description}
          </span>
        )}
      </span>
      {badge && <span className="shrink-0">{badge}</span>}
    </button>
  );
}
