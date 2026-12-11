import React, { useRef } from "react";
import { Check } from "lucide-react";
import { cn, focusRing } from "@checkstack/ui";
import {
  USAGE_REPORT_CATEGORIES,
  type ReportLevel,
  type UsageReportingLevel,
} from "@checkstack/usage-reporting-common";

/** One selectable level, derived from the report categories. */
export interface LevelOption {
  level: UsageReportingLevel;
  title: string;
  description: string;
  /** Titles of the levels this one includes (levels are cumulative). */
  includes: string[];
}

/**
 * The selectable levels, rendered FROM `USAGE_REPORT_CATEGORIES` so the cards
 * can never drift from what a report contains. `off` is appended on request.
 */
export function buildLevelOptions({
  includeOff,
}: {
  includeOff: boolean;
}): LevelOption[] {
  const options: LevelOption[] = USAGE_REPORT_CATEGORIES.map(
    (category, index) => ({
      level: category.level,
      title: category.title,
      description: category.description,
      includes: USAGE_REPORT_CATEGORIES.slice(0, index).map(
        (earlier) => earlier.title,
      ),
    }),
  );
  if (!includeOff) return options;
  return [
    {
      level: "off",
      title: "Off",
      description: "Nothing is collected and nothing is sent.",
      includes: [],
    },
    ...options,
  ];
}

export interface UsageLevelCardsProps<L extends UsageReportingLevel> {
  /** The selected level; `undefined` selects nothing (the consent step). */
  value: L | undefined;
  onChange: (level: L) => void;
  /** Offer "Off" as a card (the settings page). The consent step has buttons. */
  includeOff?: boolean;
  disabled?: boolean;
  /** Accessible name of the group. */
  label?: string;
}

/**
 * Whether `option` is part of what the selected level shares (levels are
 * cumulative, so picking Feature usage also shares Basic). Pure.
 */
export function isImpliedLevel({
  option,
  selected,
}: {
  option: LevelOption;
  selected: LevelOption | undefined;
}): boolean {
  return (
    selected !== undefined &&
    selected.level !== option.level &&
    selected.includes.includes(option.title)
  );
}

/**
 * Levels as a radio group of cards. Levels are cumulative, so the lower levels
 * the choice includes carry a muted check and "Included in <level>" (UX critic
 * M4: picking Feature usage left Basic looking unchosen). Nothing is
 * pre-selected unless `value` says so. The selected card is marked by a filled
 * check and a heavier border, never by color alone.
 */
export function UsageLevelCards<L extends UsageReportingLevel = ReportLevel>({
  value,
  onChange,
  includeOff = false,
  disabled = false,
  label = "What to share",
}: UsageLevelCardsProps<L>): React.ReactElement {
  const options = buildLevelOptions({ includeOff });
  const selectedOption = options.find((option) => option.level === value);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const move = ({ from, step }: { from: number; step: 1 | -1 }): void => {
    const next = (from + step + options.length) % options.length;
    const option = options[next];
    if (option === undefined) return;
    onChange(option.level as L);
    refs.current[next]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2">
      {options.map((option, index) => {
        const selected = option.level === value;
        const implied = isImpliedLevel({ option, selected: selectedOption });
        // Roving tabindex: the selected card, or the first when none is.
        const focusable = selected || (value === undefined && index === 0);
        return (
          <button
            key={option.level}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={focusable ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(option.level as L)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowRight") {
                event.preventDefault();
                move({ from: index, step: 1 });
              } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
                event.preventDefault();
                move({ from: index, step: -1 });
              }
            }}
            className={cn(
              "flex w-full items-start gap-3 rounded-md border bg-card p-3 text-left disabled:opacity-60",
              focusRing,
              selected
                ? "border-link ring-1 ring-link"
                : "border-border hover:bg-hover",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                selected && "border-link bg-link text-card",
                implied && "border-border-strong bg-surface-inset text-muted-foreground",
                !selected && !implied && "border-border-strong bg-card",
              )}
            >
              {(selected || implied) && <Check className="h-3 w-3" />}
            </span>
            <span className="min-w-0 space-y-1">
              <span className="block text-sm font-bold text-foreground">
                {option.title}
                {option.includes.length > 0 && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    includes {option.includes.join(" and ").toLowerCase()}
                  </span>
                )}
              </span>
              <span className="block text-sm text-muted-foreground">
                {option.description}
              </span>
              {implied && selectedOption && (
                <span className="block text-xs font-medium text-muted-foreground">
                  Included in {selectedOption.title}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
