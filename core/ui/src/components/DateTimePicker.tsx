import React, { useState, useEffect, useCallback } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Popover as PopoverRoot } from "./Popover";
import { DayPicker } from "react-day-picker";
import { Button } from "./Button";
import { Calendar, Clock } from "lucide-react";
import { controlHeight, cn, touchTarget, focusRing } from "../utils";
import "react-day-picker/style.css";
import {
  dateFieldOrder,
  from12HourInput,
  to12Hour,
  usesTwelveHourClock,
  type DateField,
  type DayPeriod,
} from "./DateTimePicker.logic";
import {
  instantOfZonedParts,
  resolveIntlZone,
  timeZoneLabel,
  zonedParts,
} from "../formatting/time-zone";
import { formatDate, formatDateTime } from "../formatting/date";
import { useTimeZonePreference } from "../hooks/useTimeZonePreference";

const DATE_FIELD_PLACEHOLDER: Record<DateField, string> = { day: "DD", month: "MM", year: "YYYY" };
const DATE_FIELD_LABEL: Record<DateField, string> = { day: "Day", month: "Month", year: "Year" };

export interface DateTimePickerProps {
  /** `null` while no complete, valid date is entered. */
  value: Date | null;
  onValueChange: (date: Date | null) => void;
  /** Earlier days are disabled in the calendar; a typed earlier time is flagged. */
  minDate?: Date;
  /** Later days are disabled in the calendar; a typed later time is flagged. */
  maxDate?: Date;
  /** Disable all interactions */
  disabled?: boolean;
  /**
   * Pick a calendar day only: no time-of-day fields, and the value is that day
   * at 00:00 of the BROWSER's zone (read it back with `getDate()` and friends).
   * It names a day, not a moment, so the display time zone does not apply. For
   * "starts on" fields where an hour is noise.
   */
  dateOnly?: boolean;
  className?: string;
}

interface FieldState {
  day: string;
  month: string;
  year: string;
  hour: string;
  minute: string;
}

const padZero = (value: number, length: number = 2): string =>
  String(value).padStart(length, "0");

// Only allow numeric characters
const filterNumeric = (value: string): string => {
  return value.replaceAll(/[^0-9]/g, "");
};

/** Days in a month (respects leap years): day 0 of the next month. */
const getDaysInMonth = (month: number, year: number): number =>
  new Date(year, month, 0).getDate();

const EMPTY_FIELDS: FieldState = { day: "", month: "", year: "", hour: "", minute: "" };

/** A shorter year is still being typed; it never becomes a date. */
const FIRST_FULL_YEAR = 1000;

/** The instant compared at the precision the fields have. */
const comparable = ({ date, dateOnly }: { date: Date; dateOnly: boolean }): number =>
  dateOnly
    ? new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
    : Math.floor(date.getTime() / 60_000);

/** What the fields show for an instant in a zone. */
function fieldsOf({ value, zone }: { value: Date; zone: string | undefined }): FieldState {
  const parts = zonedParts({ t: value.getTime(), zone });
  return {
    day: padZero(parts.day),
    month: padZero(parts.month),
    year: String(parts.year),
    hour: padZero(parts.hour),
    minute: padZero(parts.minute),
  };
}

/**
 * Combined date and time picker component with independent fields and calendar
 * popup. The fields show and take times in the user's display time zone, like
 * every other time in the app, and name that zone.
 */
export const DateTimePicker: React.FC<DateTimePickerProps> = ({
  value,
  onValueChange,
  minDate,
  maxDate,
  disabled = false,
  dateOnly = false,
  className,
}) => {
  const isValidDate = value instanceof Date && !Number.isNaN(value.getTime());
  const valueTime = isValidDate ? value.getTime() : null;

  // The value the fields stand for: the last one emitted or taken over. A value
  // that differs from it came from outside.
  const syncedTime = React.useRef(valueTime);

  const preference = useTimeZonePreference();
  const zone = dateOnly ? undefined : resolveIntlZone({ preference });

  // Initialize state from value
  const [fields, setFields] = useState<FieldState>(() =>
    isValidDate ? fieldsOf({ value, zone }) : EMPTY_FIELDS,
  );

  const [calendarOpen, setCalendarOpen] = useState(false);

  // The clock follows the viewer's locale like every other time in the app:
  // 12-hour with an AM/PM toggle in en-US, 24-hour in de-DE. `fields.hour`
  // always holds the 24-hour value; `hourDraft` is what the user is typing.
  const twelveHour = React.useMemo(() => usesTwelveHourClock(), []);
  const [hourDraft, setHourDraft] = useState<string | null>(null);
  const hour24 = Number.parseInt(fields.hour, 10);
  const clockFace = Number.isNaN(hour24) ? undefined : to12Hour({ hour24 });
  const period: DayPeriod = clockFace?.period ?? "AM";
  const hourDisplay = twelveHour
    ? clockFace
      ? String(clockFace.hour12)
      : ""
    : fields.hour;

  /** Show the value as it is now, blank when there is none. */
  const takeOverValue = useCallback(() => {
    syncedTime.current = valueTime;
    setHourDraft(null);
    setFields(
      valueTime === null
        ? EMPTY_FIELDS
        : fieldsOf({ value: new Date(valueTime), zone }),
    );
  }, [valueTime, zone]);

  const shownZone = React.useRef(zone);
  useEffect(() => {
    const zoneChanged = shownZone.current !== zone;
    shownZone.current = zone;
    if (valueTime === syncedTime.current && !(zoneChanged && valueTime !== null)) {
      return;
    }
    takeOverValue();
  }, [valueTime, zone, takeOverValue]);

  // A parent that rejects a value keeps its old one, so the prop never changes.
  // Once focus leaves the picker, show what the parent actually holds.
  const [focusLeft, setFocusLeft] = useState(0);
  useEffect(() => {
    if (focusLeft > 0 && valueTime !== syncedTime.current) takeOverValue();
  }, [focusLeft, valueTime, takeOverValue]);

  // Build date from fields or return null if any field is invalid
  const buildDate = useCallback((f: FieldState): Date | null => {
    const day = Number.parseInt(f.day, 10);
    const month = Number.parseInt(f.month, 10);
    const year = Number.parseInt(f.year, 10);
    const hour = dateOnly ? 0 : Number.parseInt(f.hour, 10);
    const minute = dateOnly ? 0 : Number.parseInt(f.minute, 10);

    if (
      Number.isNaN(day) ||
      Number.isNaN(month) ||
      Number.isNaN(year) ||
      Number.isNaN(hour) ||
      Number.isNaN(minute)
    ) {
      return null;
    }

    // Validate ranges
    if (
      day < 1 ||
      day > 31 ||
      month < 1 ||
      month > 12 ||
      year < FIRST_FULL_YEAR ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return null;
    }

    // A day the month does not have (Feb 30)
    if (day > getDaysInMonth(month, year)) return null;

    return new Date(instantOfZonedParts({ parts: { year, month, day, hour, minute }, zone }));
  }, [dateOnly, zone]);

  const applyFields = (next: FieldState) => {
    const date = buildDate(next);
    syncedTime.current = date?.getTime() ?? null;
    setFields(next);
    onValueChange(date);
  };

  const handleFieldChange = (field: keyof FieldState, inputValue: string) => {
    const filtered = filterNumeric(inputValue);
    let stored = filtered;
    if (field === "hour" && twelveHour) {
      setHourDraft(filtered);
      const converted = from12HourInput({ text: filtered, period });
      stored = converted === undefined ? "" : padZero(converted);
    }
    applyFields({ ...fields, [field]: stored });
  };

  // Validate and clamp value on blur
  const handleFieldBlur = (field: keyof FieldState) => {
    const value = Number.parseInt(fields[field], 10);
    if (Number.isNaN(value)) return;

    let clamped: number;
    let formatted: string;

    switch (field) {
      case "day": {
        const month = Number.parseInt(fields.month, 10);
        const year = Number.parseInt(fields.year, 10);
        // Use 31 as fallback if month/year aren't valid yet
        const maxDay =
          !Number.isNaN(month) && !Number.isNaN(year)
            ? getDaysInMonth(month, year)
            : 31;
        clamped = Math.min(Math.max(value, 1), maxDay);
        formatted = padZero(clamped);
        break;
      }
      case "month": {
        clamped = Math.min(Math.max(value, 1), 12);
        formatted = padZero(clamped);
        // Also re-clamp day if month changes and day is now out of range
        {
          const day = Number.parseInt(fields.day, 10);
          const year = Number.parseInt(fields.year, 10);
          if (!Number.isNaN(day) && !Number.isNaN(year)) {
            const maxDay = getDaysInMonth(clamped, year);
            if (day > maxDay) {
              applyFields({
                ...fields,
                month: padZero(clamped),
                day: padZero(maxDay),
              });
              return;
            }
          }
        }
        break;
      }
      case "year": {
        // An incomplete year stays as typed, and is flagged.
        if (value < FIRST_FULL_YEAR) return;
        formatted = String(value);
        // Also re-clamp day if year changes (for leap year Feb 29 -> 28)
        {
          const day = Number.parseInt(fields.day, 10);
          const month = Number.parseInt(fields.month, 10);
          if (!Number.isNaN(day) && !Number.isNaN(month)) {
            const maxDay = getDaysInMonth(month, value);
            if (day > maxDay) {
              applyFields({ ...fields, year: formatted, day: padZero(maxDay) });
              return;
            }
          }
        }
        break;
      }
      case "hour": {
        clamped = Math.min(Math.max(value, 0), 23);
        formatted = padZero(clamped);
        break;
      }
      case "minute": {
        clamped = Math.min(Math.max(value, 0), 59);
        formatted = padZero(clamped);
        break;
      }
      default: {
        return;
      }
    }

    if (fields[field] !== formatted) {
      applyFields({ ...fields, [field]: formatted });
    }
  };

  const handleCalendarSelect = (date: Date | undefined) => {
    if (date) {
      applyFields({
        ...fields,
        day: padZero(date.getDate()),
        month: padZero(date.getMonth() + 1),
        year: String(date.getFullYear()),
      });
      setCalendarOpen(false);
    }
  };

  // Get selected date for calendar (only if date fields are valid)
  const getSelectedDate = (): Date | undefined => {
    const day = Number.parseInt(fields.day, 10);
    const month = Number.parseInt(fields.month, 10);
    const year = Number.parseInt(fields.year, 10);
    if (
      Number.isNaN(day) ||
      Number.isNaN(month) ||
      Number.isNaN(year) ||
      year < FIRST_FULL_YEAR
    ) {
      return undefined;
    }
    return new Date(year, month - 1, day);
  };

  /** The calendar works on days: the day an instant falls on in the zone. */
  const calendarDay = (instant: Date | undefined): Date | undefined => {
    if (!instant || Number.isNaN(instant.getTime())) return undefined;
    const parts = zonedParts({ t: instant.getTime(), zone });
    return new Date(parts.year, parts.month - 1, parts.day);
  };

  const firstDay = calendarDay(minDate);
  const lastDay = calendarDay(maxDate);

  const [yearFocused, setYearFocused] = useState(false);
  const limitText = (limit: Date) =>
    dateOnly ? formatDate(limit) : formatDateTime(limit);
  let problem: string | undefined;
  if (!yearFocused && fields.year !== "" && Number(fields.year) < FIRST_FULL_YEAR) {
    problem = "Enter the year with four digits.";
  } else if (
    isValidDate &&
    minDate &&
    comparable({ date: value, dateOnly }) < comparable({ date: minDate, dateOnly })
  ) {
    problem = `Choose ${limitText(minDate)} or later.`;
  } else if (
    isValidDate &&
    maxDate &&
    comparable({ date: value, dateOnly }) > comparable({ date: maxDate, dateOnly })
  ) {
    problem = `Choose ${limitText(maxDate)} or earlier.`;
  }

  return (
    <div
      className={cn("flex flex-col items-start gap-1", className)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocusLeft((count) => count + 1);
        }
      }}
    >
      {/* Combined date and time container */}
      <div className={`flex ${controlHeight} [@media(pointer:coarse)]:h-auto [@media(pointer:coarse)]:flex-wrap max-[360px]:h-auto max-[360px]:flex-wrap items-center overflow-hidden rounded border border-input bg-card focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background${problem ? " border-destructive" : ""}`}>
        {/* Date section with calendar popup */}
        <PopoverRoot open={calendarOpen} onOpenChange={setCalendarOpen}>
          <Popover.Trigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-full w-8 rounded-none border-r max-[360px]:h-8 max-[360px]:border-r-0"
              type="button"
              disabled={disabled}
              aria-label="Open calendar"
            >
              <Calendar className="h-4 w-4" />
            </Button>
          </Popover.Trigger>

          <div className="flex items-center px-2">
            {dateFieldOrder().map((field, index) => (
              <React.Fragment key={field}>
                {index > 0 && <span className="text-muted-foreground">/</span>}
                <input
                  type="text"
                  inputMode="numeric"
                  value={fields[field]}
                  onChange={(e) => handleFieldChange(field, e.target.value)}
                  onFocus={field === "year" ? () => setYearFocused(true) : undefined}
                  onBlur={() => {
                    if (field === "year") setYearFocused(false);
                    handleFieldBlur(field);
                  }}
                  aria-invalid={problem ? true : undefined}
                  placeholder={DATE_FIELD_PLACEHOLDER[field]}
                  aria-label={DATE_FIELD_LABEL[field]}
                  className={cn(
                    field === "year" ? "w-11" : "w-7",
                    "text-center bg-transparent border-none outline-none text-sm disabled:opacity-50",
                    touchTarget,
                  )}
                  maxLength={field === "year" ? 4 : 2}
                  disabled={disabled}
                />
              </React.Fragment>
            ))}
          </div>

          <Popover.Portal>
            <Popover.Content
              className="z-50 rounded-md border bg-popover p-3 shadow-float [@media(pointer:coarse)]:px-0.5 max-[360px]:px-0.5"
              sideOffset={5}
              align="start"
            >
              <DayPicker
                mode="single"
                selected={getSelectedDate()}
                onSelect={handleCalendarSelect}
                today={calendarDay(new Date())}
                disabled={[
                  ...(firstDay ? [{ before: firstDay }] : []),
                  ...(lastDay ? [{ after: lastDay }] : []),
                ]}
                startMonth={firstDay}
                endMonth={lastDay}
                labels={{
                  // The number as it is shown ("23"), so voice control finds the day.
                  labelDayButton: (day, { selected, today }) =>
                    [
                      today && "Today",
                      day.toLocaleDateString(undefined, { dateStyle: "full" }),
                      selected && "selected",
                    ]
                      .filter(Boolean)
                      .join(", "),
                }}
                classNames={{
                  root: "rdp-root",
                  day_button: cn("rdp-day_button", touchTarget),
                  day: "rdp-day hover:bg-accent rounded-md",
                  selected: "bg-primary text-primary-foreground",
                  today: "font-bold text-primary",
                  chevron: "fill-foreground",
                  button_previous: cn("hover:bg-accent rounded-md p-1", touchTarget),
                  button_next: cn("hover:bg-accent rounded-md p-1", touchTarget),
                }}
              />
            </Popover.Content>
          </Popover.Portal>
        </PopoverRoot>

        {!dateOnly && <div className="h-6 w-px bg-border [@media(pointer:coarse)]:hidden max-[360px]:hidden" />}

        {/* Time section */}
        {!dateOnly && (
        <div className="flex items-center px-2">
          <Clock className="h-4 w-4 text-muted-foreground mr-2" />
          <input
            type="text"
            inputMode="numeric"
            value={hourDraft ?? hourDisplay}
            onChange={(e) => handleFieldChange("hour", e.target.value)}
            onBlur={() => {
              setHourDraft(null);
              handleFieldBlur("hour");
            }}
            placeholder={twelveHour ? "H" : "HH"}
            aria-label="Hour"
            className={cn("w-6 text-center bg-transparent border-none outline-none text-sm disabled:opacity-50", touchTarget)}
            maxLength={2}
            disabled={disabled}
          />
          <span className="text-muted-foreground">:</span>
          <input
            type="text"
            inputMode="numeric"
            value={fields.minute}
            onChange={(e) => handleFieldChange("minute", e.target.value)}
            onBlur={() => handleFieldBlur("minute")}
            placeholder="MM"
            aria-label="Minute"
            className={cn("w-6 text-center bg-transparent border-none outline-none text-sm disabled:opacity-50", touchTarget)}
            maxLength={2}
            disabled={disabled}
          />
          {twelveHour && (
            <button
              type="button"
              aria-label={`Time of day, ${period}. Press to switch.`}
              disabled={disabled || clockFace === undefined}
              onClick={() => {
                if (clockFace === undefined) return;
                const flipped = (hour24 + 12) % 24;
                applyFields({ ...fields, hour: padZero(flipped) });
              }}
              className={cn(
                "ml-1 rounded px-1 text-xs font-medium text-muted-foreground hover:bg-hover disabled:opacity-50",
                focusRing,
                touchTarget,
              )}
            >
              {period}
            </button>
          )}
          <span
            data-testid="date-time-zone"
            className="ml-1.5 whitespace-nowrap text-xs text-muted-foreground"
          >
            {timeZoneLabel({ t: (isValidDate ? value : new Date()).getTime(), preference })}
          </span>
        </div>
        )}
      </div>
      {problem && (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
};
