import React, { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { cn, controlHeight, focusRing, touchTarget } from "../utils";
import { to12Hour, usesTwelveHourClock, type DayPeriod } from "../formatting/clock";
import { from12HourInput } from "./DateTimePicker.logic";

const padZero = (value: number): string => String(value).padStart(2, "0");
const filterNumeric = (value: string): string => value.replaceAll(/[^0-9]/g, "");

export interface TimeOfDayInputProps {
  /** Stored form: `"HH:mm"` in 24 hours, or undefined when unset. */
  value: string | undefined;
  onChange: (next: string | undefined) => void;
  disabled?: boolean;
  id?: string;
  className?: string;
}

/** One number box: the text and placeholder of `Input`. The frame around both dims them when disabled. */
const SEGMENT =
  "w-7 border-none bg-transparent text-center text-sm text-foreground outline-none placeholder:text-muted-foreground placeholder:italic disabled:cursor-not-allowed";

/** Split a `"HH:mm"` string into its fields, tolerating partial input. */
function split(value: string | undefined): { hour: string; minute: string } {
  if (!value) return { hour: "", minute: "" };
  const [h = "", m = ""] = value.split(":");
  return { hour: h, minute: m };
}

/**
 * Time-of-day input on the viewer's clock, like every other time in the
 * product: "10:00 PM" with an AM/PM switch on a 12-hour clock, "22:00" on a
 * 24-hour one. The STORED value is always a 24-hour `"HH:mm"` string (or
 * undefined when either field is empty), the shape the automation `time`
 * condition's `after` / `before` accept, so it round-trips through YAML.
 *
 * Plain inputs, no animations - no `usePerformance` gating needed.
 */
export const TimeOfDayInput: React.FC<TimeOfDayInputProps> = ({
  value,
  onChange,
  disabled,
  id,
  className,
}) => {
  const [fields, setFields] = useState(() => split(value));
  const isInternalChange = React.useRef(false);
  // `fields.hour` always holds the 24-hour value; the draft is what is typed.
  const twelveHour = usesTwelveHourClock();
  const [hourDraft, setHourDraft] = useState<string | null>(null);
  // The switch keeps its side while the hour is empty.
  const [emptyPeriod, setEmptyPeriod] = useState<DayPeriod>("AM");
  const hour24 = Number.parseInt(fields.hour, 10);
  const face = Number.isNaN(hour24) ? undefined : to12Hour({ hour24 });
  const period = face?.period ?? emptyPeriod;
  const hourText =
    hourDraft ?? (twelveHour ? (face ? String(face.hour12) : "") : fields.hour);

  // Sync from external value changes (not our own edits).
  useEffect(() => {
    if (isInternalChange.current) {
      isInternalChange.current = false;
      return;
    }
    setFields(split(value));
  }, [value]);

  const emit = (next: { hour: string; minute: string }) => {
    isInternalChange.current = true;
    const cleared: string | undefined = undefined;
    if (next.hour === "" || next.minute === "") {
      onChange(cleared);
      return;
    }
    onChange(`${padZero(Number(next.hour))}:${padZero(Number(next.minute))}`);
  };

  const handleChange = (field: "hour" | "minute", raw: string) => {
    let filtered = filterNumeric(raw).slice(0, 2);
    if (field === "hour" && twelveHour) {
      setHourDraft(filtered);
      setEmptyPeriod(period);
      const converted = from12HourInput({ text: filtered, period });
      filtered = converted === undefined ? "" : padZero(converted);
    }
    const next = { ...fields, [field]: filtered };
    setFields(next);
    emit(next);
  };

  const flipPeriod = () => {
    if (face === undefined) {
      setEmptyPeriod(period === "AM" ? "PM" : "AM");
      return;
    }
    const next = { ...fields, hour: padZero((hour24 + 12) % 24) };
    setHourDraft(null);
    setFields(next);
    emit(next);
  };

  const handleBlur = (field: "hour" | "minute") => {
    if (field === "hour") setHourDraft(null);
    const raw = fields[field];
    if (raw === "") return;
    const n = Number(raw);
    const max = field === "hour" ? 23 : 59;
    const clamped = padZero(Math.min(Math.max(n, 0), max));
    if (clamped !== raw) {
      const next = { ...fields, [field]: clamped };
      setFields(next);
      emit(next);
    }
  };

  return (
    <div
      className={cn(
        // The same surface as `Input` (opaque card, input border, 4px radius,
        // cobalt focus ring), so it never reads as disabled next to its
        // neighbours (visual QA OV-38).
        "inline-flex items-center rounded border border-input bg-card px-2.5",
        "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
        disabled && "opacity-50",
        controlHeight,
        className,
      )}
    >
      <Clock className="h-4 w-4 text-muted-foreground mr-2" />
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={hourText}
        onChange={(event) => handleChange("hour", event.target.value)}
        onBlur={() => handleBlur("hour")}
        placeholder="HH"
        aria-label="Hour"
        className={cn(SEGMENT, touchTarget)}
        maxLength={2}
        disabled={disabled}
      />
      <span className="text-muted-foreground">:</span>
      <input
        type="text"
        inputMode="numeric"
        value={fields.minute}
        onChange={(event) => handleChange("minute", event.target.value)}
        onBlur={() => handleBlur("minute")}
        placeholder="MM"
        aria-label="Minute"
        className={cn(SEGMENT, touchTarget)}
        maxLength={2}
        disabled={disabled}
      />
      {twelveHour && (
        <button
          type="button"
          aria-label={`Time of day, ${period}. Press to switch.`}
          disabled={disabled}
          onClick={flipPeriod}
          className={cn(
            "ml-1 rounded px-1 text-xs font-medium text-muted-foreground hover:bg-hover",
            focusRing,
            touchTarget,
          )}
        >
          {period}
        </button>
      )}
    </div>
  );
};
