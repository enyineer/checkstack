import {
  REFRESH_INTERVALS,
  TIME_RANGE_PRESETS,
  TimeExpressionSchema,
  describeTimeRange,
  isRelativeTimeRange,
  zoomOutTimeRange,
  type ResolvedTimeRange,
  type TimeRange,
} from "@checkstack/common";
import React, { useState } from "react";
import { ChevronDown, Clock, RefreshCw, ZoomOut } from "lucide-react";
import {
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  cn,
  usePerformance,
  Label,
} from "@checkstack/ui";
import { formatTimestamp } from "../lib/format";

/** Absolute ranges show their actual bounds; relative ones their label. */
function rangeLabel({
  range,
  resolved,
}: {
  range: TimeRange;
  resolved: ResolvedTimeRange;
}): string {
  if (isRelativeTimeRange({ range })) return describeTimeRange({ range });
  return `${formatTimestamp(resolved.from.getTime())} → ${formatTimestamp(resolved.to.getTime())}`;
}

const CustomRangeForm: React.FC<{
  range: TimeRange;
  onApply: (range: TimeRange) => void;
}> = ({ range, onApply }) => {
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const fromOk = TimeExpressionSchema.safeParse(from).success;
  const toOk = TimeExpressionSchema.safeParse(to).success;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (fromOk && toOk) onApply({ from, to });
      }}
    >
      <p className="text-xs font-medium text-muted-foreground">Custom range</p>
      <Label className="font-normal leading-normal block space-y-1">
        <span className="text-xs text-muted-foreground">From</span>
        <Input
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          aria-invalid={!fromOk}
          className={cn(
            "font-mono text-xs",
            !fromOk && "border-destructive",
          )}
        />
      </Label>
      <Label className="font-normal leading-normal block space-y-1">
        <span className="text-xs text-muted-foreground">To</span>
        <Input
          value={to}
          onChange={(e) => setTo(e.target.value)}
          aria-invalid={!toOk}
          className={cn("font-mono text-xs", !toOk && "border-destructive")}
        />
      </Label>
      <p className="text-[11px] leading-snug text-muted-foreground">
        Use <code className="font-mono">now</code>,{" "}
        <code className="font-mono">now-6h</code>,{" "}
        <code className="font-mono">now-7d</code> or an ISO timestamp.
      </p>
      <Button
        type="submit"
        size="sm"
        className="w-full"
        disabled={!fromOk || !toOk}
      >
        Apply time range
      </Button>
    </form>
  );
};

/** Grafana-style time picker: quick ranges + a custom from/to form. */
export const TimeRangePicker: React.FC<{
  range: TimeRange;
  resolved: ResolvedTimeRange;
  onChange: (range: TimeRange) => void;
}> = ({ range, resolved, onChange }) => {
  const [open, setOpen] = useState(false);
  const apply = (next: TimeRange) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <div className="flex items-center">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="secondary" size="sm" className="gap-2 rounded-r-none">
            <Clock className="h-4 w-4 text-muted-foreground" />
            <span className="max-w-[18rem] truncate">
              {rangeLabel({ range, resolved })}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-[min(30rem,calc(100vw-2rem))] p-0"
        >
          {/* Stacked on phones (presets under the custom range), side by side from sm. */}
          <div className="grid divide-y divide-border sm:grid-cols-[1fr_11rem] sm:divide-x sm:divide-y-0">
            <div className="p-4">
              {/* Remount on open so the form starts from the current range. */}
              <CustomRangeForm
                key={`${range.from}|${range.to}`}
                range={range}
                onApply={apply}
              />
            </div>
            <div className="max-h-80 overflow-y-auto p-1">
              {TIME_RANGE_PRESETS.map((preset) => {
                const active =
                  preset.range.from === range.from &&
                  preset.range.to === range.to;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => apply(preset.range)}
                    className={cn(
                      "block w-full rounded px-3 py-1.5 text-left text-sm hover:bg-accent",
                      active && "bg-hover font-medium text-foreground",
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </PopoverContent>
      </Popover>
      <Tooltip content="Zoom out (2x)">
        <Button
          variant="secondary"
          size="sm"
          aria-label="Zoom out time range"
          className="-ml-px rounded-l-none px-2"
          onClick={() => onChange(zoomOutTimeRange({ range: resolved }))}
        >
          <ZoomOut className="h-4 w-4" />
        </Button>
      </Tooltip>
    </div>
  );
};

/** Refresh-now button + auto-refresh interval dropdown. */
export const RefreshPicker: React.FC<{
  refreshSeconds: number;
  onChange: (seconds: number) => void;
  onRefresh: () => void;
  fetching: boolean;
}> = ({ refreshSeconds, onChange, onRefresh, fetching }) => {
  const [open, setOpen] = useState(false);
  const { isLowPower } = usePerformance();
  const current = REFRESH_INTERVALS.find((r) => r.seconds === refreshSeconds);
  return (
    <div className="flex items-center">
      <Tooltip content="Refresh dashboard">
        <Button
          variant="secondary"
          size="sm"
          aria-label="Refresh dashboard"
          className="rounded-r-none px-2"
          onClick={onRefresh}
        >
          <RefreshCw
            className={cn("h-4 w-4", fetching && !isLowPower && "animate-spin")}
          />
        </Button>
      </Tooltip>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="secondary"
            size="sm"
            aria-label="Auto refresh interval"
            className={cn(
              "-ml-px gap-1 rounded-l-none px-2",
              refreshSeconds > 0 && "text-primary",
            )}
          >
            {refreshSeconds > 0 && (
              <span className="text-xs">{current?.label}</span>
            )}
            <ChevronDown className="h-3.5 w-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-36 p-1">
          <p className="px-3 py-1.5 text-xs font-medium text-muted-foreground">
            Auto refresh
          </p>
          {REFRESH_INTERVALS.map((interval) => (
            <button
              key={interval.seconds}
              type="button"
              onClick={() => {
                onChange(interval.seconds);
                setOpen(false);
              }}
              className={cn(
                "block w-full rounded px-3 py-1.5 text-left text-sm hover:bg-accent",
                interval.seconds === refreshSeconds &&
                  "bg-hover font-medium text-foreground",
              )}
            >
              {interval.label}
            </button>
          ))}
        </PopoverContent>
      </Popover>
    </div>
  );
};
