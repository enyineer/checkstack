import React, { useState, useEffect, useCallback } from "react";
import * as Popover from "@radix-ui/react-popover";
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

const DATE_FIELD_PLACEHOLDER: Record<DateField, string> = { day: "DD", month: "MM", year: "YYYY" };
const DATE_FIELD_LABEL: Record<DateField, string> = { day: "Day", month: "Month", year: "Year" };

export interface DateTimePickerProps {
  /** `null` while no complete, valid date is entered. */
  value: Date | null;
  onValueChange: (date: Date | null) => void;
  minDate?: Date;
  maxDate?: Date;
  /** Disable all interactions */
  disabled?: boolean;
  /**
   * Pick a calendar day only: no time-of-day fields, and the value is that day
   * at 00:00 local time. For "starts on" fields where an hour is noise.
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

/**
 * Combined date and time picker component with independent fields and calendar popup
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

  // Track if the change came from internal editing
  const isInternalChange = React.useRef(false);

  // Initialize state from value
  const [fields, setFields] = useState<FieldState>(() => ({
    day: isValidDate ? padZero(value.getDate()) : "",
    month: isValidDate ? padZero(value.getMonth() + 1) : "",
    year: isValidDate ? String(value.getFullYear()) : "",
    hour: isValidDate ? padZero(value.getHours()) : "",
    minute: isValidDate ? padZero(value.getMinutes()) : "",
  }));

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

  // Sync state when value prop changes from outside (not from internal editing)
  useEffect(() => {
    if (isInternalChange.current) {
      isInternalChange.current = false;
      return;
    }
    if (isValidDate) {
      setFields({
        day: padZero(value.getDate()),
        month: padZero(value.getMonth() + 1),
        year: String(value.getFullYear()),
        hour: padZero(value.getHours()),
        minute: padZero(value.getMinutes()),
      });
    }
  }, [value, isValidDate]);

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
      year < 1 ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return null;
    }

    // Create date and check if it's valid (handles Feb 30, etc.)
    const date = new Date(year, month - 1, day, hour, minute, 0, 0);
    // If the date rolled over to the next month, it was invalid
    if (date.getMonth() !== month - 1 || date.getDate() !== day) {
      return null;
    }

    return date;
  }, [dateOnly]);

  const handleFieldChange = (field: keyof FieldState, inputValue: string) => {
    const filtered = filterNumeric(inputValue);
    let stored = filtered;
    if (field === "hour" && twelveHour) {
      setHourDraft(filtered);
      const converted = from12HourInput({ text: filtered, period });
      stored = converted === undefined ? "" : padZero(converted);
    }
    const newFields = { ...fields, [field]: stored };
    setFields(newFields);
    isInternalChange.current = true;
    onValueChange(buildDate(newFields));
  };

  // Helper to get days in a month (respects leap years)
  const getDaysInMonth = (month: number, year: number): number => {
    // Use Date to calculate (day 0 of next month = last day of current month)
    return new Date(year, month, 0).getDate();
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
              const newFields = {
                ...fields,
                month: padZero(clamped),
                day: padZero(maxDay),
              };
              setFields(newFields);
              isInternalChange.current = true;
              onValueChange(buildDate(newFields));
              return;
            }
          }
        }
        break;
      }
      case "year": {
        clamped = Math.max(value, 1);
        formatted = String(clamped);
        // Also re-clamp day if year changes (for leap year Feb 29 -> 28)
        {
          const day = Number.parseInt(fields.day, 10);
          const month = Number.parseInt(fields.month, 10);
          if (!Number.isNaN(day) && !Number.isNaN(month)) {
            const maxDay = getDaysInMonth(month, clamped);
            if (day > maxDay) {
              const newFields = {
                ...fields,
                year: String(clamped),
                day: padZero(maxDay),
              };
              setFields(newFields);
              isInternalChange.current = true;
              onValueChange(buildDate(newFields));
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
      const newFields = { ...fields, [field]: formatted };
      setFields(newFields);
      isInternalChange.current = true;
      onValueChange(buildDate(newFields));
    }
  };

  const handleCalendarSelect = (date: Date | undefined) => {
    if (date) {
      const newFields = {
        ...fields,
        day: padZero(date.getDate()),
        month: padZero(date.getMonth() + 1),
        year: String(date.getFullYear()),
      };
      setFields(newFields);
      onValueChange(buildDate(newFields));
      setCalendarOpen(false);
    }
  };

  // Get selected date for calendar (only if date fields are valid)
  const getSelectedDate = (): Date | undefined => {
    const day = Number.parseInt(fields.day, 10);
    const month = Number.parseInt(fields.month, 10);
    const year = Number.parseInt(fields.year, 10);
    if (Number.isNaN(day) || Number.isNaN(month) || Number.isNaN(year)) {
      return undefined;
    }
    return new Date(year, month - 1, day);
  };

  return (
    <div className={`flex items-center ${className ?? ""}`}>
      {/* Combined date and time container */}
      <div className={`flex ${controlHeight} [@media(pointer:coarse)]:h-auto [@media(pointer:coarse)]:flex-wrap max-[360px]:h-auto max-[360px]:flex-wrap items-center overflow-hidden rounded border border-input bg-card focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background`}>
        {/* Date section with calendar popup */}
        <Popover.Root open={calendarOpen} onOpenChange={setCalendarOpen}>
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
                  onBlur={() => handleFieldBlur(field)}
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
                fromDate={minDate}
                toDate={maxDate}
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
        </Popover.Root>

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
                const newFields = { ...fields, hour: padZero(flipped) };
                setFields(newFields);
                isInternalChange.current = true;
                onValueChange(buildDate(newFields));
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
        </div>
        )}
      </div>
    </div>
  );
};
