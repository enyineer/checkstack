import React from "react";
import { SeriesSwatch, usePerformance, type SeriesStyle } from "@checkstack/ui";
import type { Shift } from "@checkstack/oncall-common";
import {
  dayMarks,
  describeBar,
  personStyles,
  timelineBars,
  type TimelineBar,
} from "../timeline.logic";

export interface TimelineRow {
  id: string;
  label: string;
  shifts: readonly Shift[];
  /** The result row is drawn heavier. */
  emphasis?: boolean;
}

const rowHeight = (emphasis: boolean | undefined): string =>
  emphasis ? "h-9" : "h-6";

/**
 * The shifts of a schedule over a period: one row per layer and the final
 * result, a column per day. Plain positioned blocks: no animation and no blur,
 * so there is nothing heavy to switch off on a low-power device (the hover
 * fade is the only motion and it is dropped there).
 *
 * Every block is also a list item with the person and the times, so the
 * timeline reads out to a screen reader without the colors.
 */
export const ScheduleTimeline: React.FC<{
  rows: readonly TimelineRow[];
  from: Date;
  to: Date;
  timeZone: string;
}> = ({ rows, from, to, timeZone }) => {
  const { isLowPower } = usePerformance();
  const marks = React.useMemo(
    () => dayMarks({ from, to, timeZone }),
    [from, to, timeZone],
  );
  const styles = React.useMemo(
    () => personStyles({ shifts: rows.flatMap((row) => row.shifts) }),
    [rows],
  );
  const barsByRow = React.useMemo(
    () =>
      rows.map((row) => ({
        row,
        bars: timelineBars({ shifts: row.shifts, from, to }),
      })),
    [rows, from, to],
  );

  return (
    <div
      className="overflow-x-auto rounded-md border border-border bg-card"
      data-testid="schedule-timeline"
    >
      <div
        className="min-w-[52rem] p-3"
        data-testid="schedule-timeline-content"
      >
        {/* The header and every row end in the same 3rem gutter: the last
            (partial) day's label starts near the grid's end and extends into it,
            so it is never clipped. */}
        <div
          className="relative ml-28 mr-12 h-5 text-xs text-muted-foreground"
          data-testid="schedule-timeline-header"
        >
          {marks.map((mark) => (
            <span
              key={mark.leftPercent}
              data-testid="timeline-day-label"
              className={`absolute top-0 whitespace-nowrap ${mark.weekStart ? "font-medium text-foreground" : ""}`}
              style={{ left: `${mark.leftPercent}%` }}
            >
              {mark.label}
            </span>
          ))}
        </div>
        <div className="space-y-1.5">
          {barsByRow.map(({ row, bars }) => (
            <div key={row.id} className="flex items-center">
              <div
                className={`w-28 shrink-0 truncate pr-2 text-xs ${row.emphasis ? "font-semibold" : "text-muted-foreground"}`}
                title={row.label}
              >
                {row.label}
              </div>
              <div
                className={`relative flex-1 rounded-sm bg-surface-inset ${rowHeight(row.emphasis)}`}
              >
                {marks.map((mark) => (
                  <span
                    key={mark.leftPercent}
                    aria-hidden="true"
                    className={`absolute inset-y-0 w-px ${mark.weekStart ? "bg-border" : "bg-border/50"}`}
                    style={{ left: `${mark.leftPercent}%` }}
                  />
                ))}
                <ul className="contents">
                  {bars.map((bar) => (
                    <Block
                      key={bar.key}
                      bar={bar}
                      style={styles.get(bar.userKey)}
                      timeZone={timeZone}
                      animate={!isLowPower}
                    />
                  ))}
                </ul>
              </div>
              <div
                aria-hidden="true"
                className="w-12 shrink-0"
                data-testid={`schedule-timeline-gutter`}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const Block: React.FC<{
  bar: TimelineBar;
  style: SeriesStyle | undefined;
  timeZone: string;
  animate: boolean;
}> = ({ bar, style, timeZone, animate }) => {
  const label = describeBar({ bar, timeZone });
  return (
    <li
      className={`absolute inset-y-0.5 overflow-hidden flex items-center gap-1 rounded-sm border border-border-strong bg-surface-inset px-1 text-xs leading-5 text-foreground ${animate ? "transition-opacity hover:opacity-80" : ""}`}
      style={{
        left: `${bar.leftPercent}%`,
        width: `${bar.widthPercent}%`,
      }}
      title={label}
      aria-label={label}
    >
      {style && <SeriesSwatch filled color={style.color} dash={style.dash} />}
      <span className="block min-w-0 truncate">{bar.name}</span>
    </li>
  );
};
