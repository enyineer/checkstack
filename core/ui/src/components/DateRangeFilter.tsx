import React, { useState } from "react";
import { Calendar } from "lucide-react";
import { resolveTimeRange, TIME_RANGE_PRESETS } from "@checkstack/common";
import { DateTimePicker } from "./DateTimePicker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./Select";

export interface DateRange {
  startDate: Date;
  endDate: Date;
}

/** The ranges code names itself. Every range of the top bar has its short form as id. */
export enum DateRangePreset {
  Last24Hours = "24h",
  Last7Days = "7d",
  Last30Days = "30d",
  Custom = "custom",
}

export interface DateRangeFilterProps {
  value: DateRange;
  /** Called when a range is picked from the list. */
  onValueChange: (range: DateRange) => void;
  /** Called while the start or end of a custom range changes. Default: `onValueChange`. */
  onCustomValueChange?: (range: DateRange) => void;
  /** Disable all interactions (list and date pickers) */
  disabled?: boolean;
  className?: string;
}

/** The ranges of the top bar, in its words, and "Custom". */
export const PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  shortLabel: string;
}> = [
  ...TIME_RANGE_PRESETS.map((preset) => ({
    id: preset.short,
    label: preset.label,
    shortLabel: preset.short,
  })),
  { id: DateRangePreset.Custom, label: "Custom", shortLabel: "Custom" },
];

/** The dates of a range by its id. "Custom" starts from the last 7 days. */
export function getPresetRange(preset: string): DateRange {
  const known =
    TIME_RANGE_PRESETS.find((candidate) => candidate.short === preset) ??
    TIME_RANGE_PRESETS.find((candidate) => candidate.short === DateRangePreset.Last7Days);
  const { from, to } = resolveTimeRange({
    range: known?.range ?? { from: "now-7d", to: "now" },
    now: new Date(),
  });
  return { startDate: from, endDate: to };
}

/** How far a range may be off and still be the named one: it ages while it is shown. */
const PRESET_TOLERANCE = 0.04;

/** The id of the range these dates are, or "custom". */
export function detectPreset(range: DateRange): string {
  const now = Date.now();
  const age = now - range.startDate.getTime();
  const match = TIME_RANGE_PRESETS.find((preset) => {
    const named = getPresetRange(preset.short);
    const length = named.endDate.getTime() - named.startDate.getTime();
    const slack = length * PRESET_TOLERANCE;
    return (
      Math.abs(age - length) <= slack &&
      Math.abs(now - range.endDate.getTime()) <= slack
    );
  });
  return match?.short ?? DateRangePreset.Custom;
}

/**
 * The time range inside a drawer, where the top bar is covered. It offers the
 * same ranges in the same words, plus a start and end of your own. A full page
 * does not use it: its route sets `scope: { time: true }` and it reads the
 * range of the top bar with `useGlobalScope()`.
 */
export const DateRangeFilter: React.FC<DateRangeFilterProps> = ({
  value,
  onValueChange,
  onCustomValueChange,
  disabled = false,
  className,
}) => {
  // The pick stays the pick while its dates age; other dates are looked up.
  const [picked, setPicked] = useState<{ id: string; start: number } | null>(null);
  const start = value.startDate.getTime();
  const active = picked?.start === start ? picked.id : detectPreset(value);
  const custom = active === DateRangePreset.Custom;

  const pick = (id: string) => {
    if (id === DateRangePreset.Custom) {
      setPicked({ id, start });
      return;
    }
    const next = getPresetRange(id);
    setPicked({ id, start: next.startDate.getTime() });
    onValueChange(next);
  };

  const changeCustom = (next: DateRange) => {
    setPicked({ id: DateRangePreset.Custom, start: next.startDate.getTime() });
    (onCustomValueChange ?? onValueChange)(next);
  };

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={active} onValueChange={pick} disabled={disabled}>
          <SelectTrigger className="w-full sm:w-44" aria-label="Time range">
            <span className="flex min-w-0 items-center gap-2">
              <Calendar className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <SelectValue />
            </span>
          </SelectTrigger>
          <SelectContent>
            {PRESETS.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {preset.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {custom && (
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <DateTimePicker
              value={value.startDate}
              onValueChange={(startDate) => {
                if (startDate && !disabled) changeCustom({ ...value, startDate });
              }}
              maxDate={value.endDate}
              disabled={disabled}
            />
            <span className="text-sm text-muted-foreground">to</span>
            <DateTimePicker
              value={value.endDate}
              onValueChange={(endDate) => {
                if (endDate && !disabled) changeCustom({ ...value, endDate });
              }}
              minDate={value.startDate}
              maxDate={new Date()}
              disabled={disabled}
            />
          </div>
        )}
      </div>
      {custom && value.startDate >= value.endDate && (
        <p className="mt-2 text-sm text-destructive">
          The start must be before the end
        </p>
      )}
    </div>
  );
};

/** Create a default date range (last 7 days) */
export function getDefaultDateRange(): DateRange {
  return getPresetRange(DateRangePreset.Last7Days);
}
