import * as React from "react";
import { cn } from "../utils";
import { Input } from "./Input";
import { commitNumber, numberToDraft } from "./NumberInput.logic";

export interface NumberInputProps {
  id?: string;
  value: number | undefined;
  /** Called on blur / Enter with the clamped value; `undefined` clears an optional field. */
  onChange: (value: number | undefined) => void;
  /** An empty input clears the value instead of restoring it. */
  optional?: boolean;
  min?: number;
  max?: number;
  /** Round to a whole number. */
  integer?: boolean;
  /** Unit shown after the input, e.g. "MB" or "lines". Not for durations: use `DurationInput`. */
  unit?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Smaller control for dense editors (panel options). */
  size?: "default" | "sm";
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
}

/**
 * A number field for counts, sizes and limits. It keeps what you type while
 * you type and commits on blur or Enter: the value is rounded (integer
 * fields) and clamped to `min` / `max`, an empty optional field clears, and
 * text that is not a number goes back to the previous value. A time span is
 * not a plain number: use `DurationInput` for it.
 *
 * No animation or blur: nothing to gate on `usePerformance`.
 */
export const NumberInput: React.FC<NumberInputProps> = ({
  id,
  value,
  onChange,
  optional = false,
  min,
  max,
  integer = false,
  unit,
  placeholder,
  disabled,
  invalid,
  size = "default",
  className,
  ...aria
}) => {
  const [draft, setDraft] = React.useState(numberToDraft(value));
  // Follow a new value from outside without an effect: only a genuinely new
  // value replaces what the person is typing.
  const [seen, setSeen] = React.useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(numberToDraft(value));
  }

  const commit = () => {
    const result = commitNumber({ draft, current: value, optional, min, max, integer });
    if (result.kind === "revert") {
      setDraft(numberToDraft(value));
      return;
    }
    setDraft(numberToDraft(result.value));
    if (result.value !== value) onChange(result.value);
  };

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Input
        id={id}
        inputMode={integer ? "numeric" : "decimal"}
        value={draft}
        placeholder={placeholder ?? (optional ? "Not set" : undefined)}
        disabled={disabled}
        invalid={invalid}
        className={cn(size === "sm" && "h-8 text-sm", unit !== undefined && "w-40")}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
        {...aria}
      />
      {unit !== undefined && <span className="text-sm text-muted-foreground">{unit}</span>}
    </div>
  );
};
