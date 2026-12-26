import React from "react";
import { Check } from "lucide-react";
import { cn, OptionCard, OptionCardGroup } from "@checkstack/ui";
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

  return (
    <OptionCardGroup
      ariaLabel={label}
      value={value ?? null}
      onValueChange={(next) => {
        const chosen = options.find((option) => option.level === next);
        if (chosen && !disabled) onChange(chosen.level as L);
      }}
    >
      {options.map((option) => {
        const selected = option.level === value;
        const implied = isImpliedLevel({ option, selected: selectedOption });
        return (
          <OptionCard
            key={option.level}
            value={option.level}
            disabled={disabled}
            icon={
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                  selected && "border-link bg-link text-card",
                  implied && "border-border-strong bg-surface-inset text-muted-foreground",
                  !selected && !implied && "border-border-strong bg-card",
                )}
              >
                {(selected || implied) && <Check className="h-3 w-3" />}
              </span>
            }
            title={
              <>
                {option.title}
                {option.includes.length > 0 && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    includes {option.includes.join(" and ").toLowerCase()}
                  </span>
                )}
              </>
            }
            description={
              <>
                <span className="block text-sm">{option.description}</span>
                {implied && selectedOption && (
                  <span className="mt-1 block text-xs font-medium">
                    Included in {selectedOption.title}
                  </span>
                )}
              </>
            }
          />
        );
      })}
    </OptionCardGroup>
  );
}
