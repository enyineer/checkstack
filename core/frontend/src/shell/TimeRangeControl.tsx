import React, { useState } from "react";
import { Clock, ChevronDown } from "lucide-react";
import { useGlobalScope } from "@checkstack/frontend-api";
import {
  REFRESH_INTERVALS,
  TIME_RANGE_PRESETS,
  describeTimeRange,
} from "@checkstack/common";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
  focusRing,
} from "@checkstack/ui";

/**
 * The top bar's time range: a preset list plus the auto-refresh interval.
 * Writes the global scope (`from` / `to` / `refresh` URL params); pages read
 * it through `useGlobalScope()`.
 */
export function TimeRangeControl(): React.ReactElement {
  const scope = useGlobalScope();
  const [open, setOpen] = useState(false);
  const preset = TIME_RANGE_PRESETS.find(
    (candidate) =>
      candidate.range.from === scope.timeRange.from &&
      candidate.range.to === scope.timeRange.to,
  );
  const label = preset?.short ?? describeTimeRange({ range: scope.timeRange });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Time range: ${describeTimeRange({ range: scope.timeRange })}`}
          className={cn(
            "inline-flex h-8 min-w-0 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-sm text-foreground hover:bg-muted",
            focusRing,
          )}
        >
          <Clock
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span className="numeric min-w-0 max-w-[6rem] truncate sm:max-w-[10rem]">
            {label}
          </span>
          <ChevronDown
            className="hidden h-3.5 w-3.5 text-muted-foreground sm:block"
            aria-hidden
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <div className="px-2 pb-1 pt-1 text-xs font-medium text-muted-foreground">
          Time range
        </div>
        <ul className="space-y-0.5" role="listbox" aria-label="Time range">
          {TIME_RANGE_PRESETS.map((candidate) => {
            const selected = candidate === preset;
            return (
              <li key={candidate.short}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    scope.setTimeRange({ range: candidate.range });
                    setOpen(false);
                  }}
                  className={cn(
                    "w-full rounded px-2 py-1.5 text-left text-sm hover:bg-muted",
                    selected && "bg-inset font-bold text-link",
                    focusRing,
                  )}
                >
                  {candidate.label}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 border-t border-border px-2 pt-2">
          <div className="pb-1 text-xs font-medium text-muted-foreground">
            Auto-refresh
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Auto-refresh">
            {REFRESH_INTERVALS.map((interval) => {
              const selected = interval.seconds === scope.refreshSeconds;
              return (
                <button
                  key={interval.seconds}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => scope.setRefresh({ seconds: interval.seconds })}
                  className={cn(
                    "rounded border border-border bg-surface px-2 py-0.5 text-xs numeric hover:bg-muted",
                    selected && "border-link text-link font-bold",
                    focusRing,
                  )}
                >
                  {interval.label}
                </button>
              );
            })}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
