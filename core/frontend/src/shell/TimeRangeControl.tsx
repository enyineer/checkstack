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
  Button,
  ListboxOption,
  SegmentedControl,
  formatDateTime,
  useIsMobile,
} from "@checkstack/ui";

/**
 * The top bar's time range: a preset list plus the auto-refresh interval.
 * Writes the global scope (`from` / `to` / `refresh` URL params); pages read
 * it through `useGlobalScope()`.
 */
export function TimeRangeControl(): React.ReactElement {
  const scope = useGlobalScope();
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const preset = TIME_RANGE_PRESETS.find(
    (candidate) =>
      candidate.range.from === scope.timeRange.from &&
      candidate.range.to === scope.timeRange.to,
  );
  // The same words as every other time range; the short form only on a phone.
  const label = describeTimeRange({
    range: scope.timeRange,
    formatInstant: formatDateTime,
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          aria-label={`Time range: ${label}`}
          className="min-w-0"
        >
          <Clock
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span className="numeric hidden min-w-0 max-w-[6rem] truncate min-[360px]:block sm:max-w-[10rem]">
            <span className="sm:hidden">{preset?.short ?? "Custom"}</span>
            <span className="hidden sm:inline">{label}</span>
          </span>
          <ChevronDown
            className="hidden h-3.5 w-3.5 text-muted-foreground sm:block"
            aria-hidden
          />
        </Button>
      </PopoverTrigger>
      {/* On a phone the button sits at the left: from its left edge the menu
          fits, from its right edge it was pushed away to the screen's edge. */}
      <PopoverContent align={isMobile ? "start" : "end"} className="w-64 p-2">
        <div className="px-2 pb-1 pt-1 text-xs font-medium text-muted-foreground">
          Time range
        </div>
        <div className="space-y-0.5" role="listbox" aria-label="Time range">
          {TIME_RANGE_PRESETS.map((candidate) => (
            <ListboxOption
              key={candidate.short}
              selected={candidate === preset}
              onSelect={() => {
                scope.setTimeRange({ range: candidate.range });
                setOpen(false);
              }}
            >
              {candidate.label}
            </ListboxOption>
          ))}
        </div>
        <div className="mt-2 border-t border-border px-2 pt-2">
          <div className="pb-1 text-xs font-medium text-muted-foreground">
            Auto-refresh
          </div>
          <SegmentedControl
            ariaLabel="Auto-refresh"
            size="sm"
            value={String(scope.refreshSeconds)}
            onValueChange={(value) => scope.setRefresh({ seconds: Number(value) })}
            options={REFRESH_INTERVALS.map((interval) => ({
              value: String(interval.seconds),
              label: interval.label,
            }))}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
