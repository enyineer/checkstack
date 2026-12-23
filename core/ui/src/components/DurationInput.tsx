import React from "react";
import {
  DURATION_UNIT_MS,
  formatDuration,
  type DurationStorageUnit,
} from "@checkstack/common";
import { DURATION_UNIT_LABELS } from "@checkstack/common/host";

import { cn, focusRing, touchTarget, controlHeightSm } from "../utils";
import { Input } from "./Input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./Select";
import {
  amountIn,
  displayUnit,
  durationBoundsError,
  editableUnitOf,
  editableUnits,
  msFromStored,
  presetOptions,
  storedFromInput,
} from "./DurationInput.logic";

/**
 * The units of the single-unit object form (`{ seconds } | { minutes } |
 * { hours }`), the shape automation `for:` dwells store.
 */
export type DurationUnit = "seconds" | "minutes" | "hours";

/** A single-unit duration object: `{ seconds: 30 }`, `{ minutes: 5 }`, ... */
export type DurationValue = Partial<Record<DurationUnit, number>>;

interface DurationInputBaseProps {
  disabled?: boolean;
  id?: string;
  className?: string;
  /** Accessible name of the unit picker. */
  unitAriaLabel?: string;
  /** Quick picks as duration literals (`"30s"`, `"1m"`, `"1h"`). */
  presets?: readonly string[];
  /** Smallest allowed value, as a literal (`"30s"`). Shown as an inline message. */
  min?: string;
  /** Largest allowed value, as a literal (`"24h"`). */
  max?: string;
  /** Render the control as invalid (an error is shown elsewhere). */
  invalid?: boolean;
  /** Ids of the texts that describe the number input. */
  ariaDescribedBy?: string;
  /** Called when the input loses focus (forms validate formats on blur). */
  onBlur?: () => void;
}

/** A duration stored as the single-unit object (the default, for existing callers). */
export interface DurationObjectInputProps extends DurationInputBaseProps {
  storedAs?: "object";
  /** `null` = nothing set. */
  value: DurationValue | null;
  onValueChange: (value: DurationValue | null) => void;
  /** Unit shown for an empty value. Defaults to "minutes". */
  defaultUnit?: DurationUnit;
}

/** A duration stored as a number in one unit (`timeoutMs`, `intervalSeconds`, ...). */
export interface DurationNumberInputProps extends DurationInputBaseProps {
  storedAs: DurationStorageUnit;
  /** `null` = nothing set. */
  value: number | null;
  onValueChange: (value: number | null) => void;
}

export type DurationInputProps = DurationObjectInputProps | DurationNumberInputProps;

const OBJECT_UNIT_TO_STORAGE: Record<DurationUnit, DurationStorageUnit> = {
  seconds: "s",
  minutes: "min",
  hours: "h",
};

/**
 * One duration input for every stored shape: presets for the common values
 * plus a custom "number + unit". The value is STORED as the field already
 * stores it (a number in `storedAs`, or the single-unit object), so adopting
 * the input never migrates data. `min` / `max` show an inline message; the
 * schema (`field.duration`) enforces the same bounds on the server.
 *
 * No animations or blur, so nothing to gate on `usePerformance`.
 */
export const DurationInput: React.FC<DurationInputProps> = (props) => {
  const {
    disabled,
    id,
    className,
    unitAriaLabel = "Duration unit",
    presets,
    min,
    max,
    invalid,
    onBlur,
  } = props;
  const storedAs = props.storedAs ?? "object";
  const ms = msFromStored({ value: props.value ?? undefined, storedAs });
  const units = editableUnits({ storedAs, min });

  // The unit the person chose stays put while they type (typing 90 in seconds
  // must not jump to "1.5 minutes"); it follows the value when it changes from
  // outside (a preset, a reset).
  const fallbackUnit =
    props.storedAs === undefined || props.storedAs === "object"
      ? OBJECT_UNIT_TO_STORAGE[(props as DurationObjectInputProps).defaultUnit ?? "minutes"]
      : undefined;
  const [unit, setUnit] = React.useState<DurationStorageUnit>(() =>
    ms === undefined && fallbackUnit ? fallbackUnit : displayUnit({ ms, storedAs, min }),
  );
  const lastEmitted = React.useRef<number | undefined>(ms);
  React.useEffect(() => {
    if (ms !== lastEmitted.current) {
      lastEmitted.current = ms;
      if (ms !== undefined) setUnit(displayUnit({ ms, storedAs, min }));
    }
  }, [ms, storedAs, min]);

  const emit = (nextMs: number | undefined, nextUnit: DurationStorageUnit) => {
    const amount = nextMs === undefined ? undefined : nextMs / unitMs(nextUnit);
    const stored = storedFromInput({ amount, unit: nextUnit, storedAs });
    lastEmitted.current = msFromStored({ value: stored, storedAs });
    if (props.storedAs === undefined || props.storedAs === "object") {
      props.onValueChange((stored as DurationValue | undefined) ?? null);
    } else {
      props.onValueChange((stored as number | undefined) ?? null);
    }
  };

  const boundsError = durationBoundsError({ ms, min, max });
  const options = presetOptions({ presets });
  const showInvalid = invalid || boundsError !== undefined;
  const messageId = id ? `${id}-duration-message` : undefined;

  return (
    <div className={cn("space-y-1.5", className)}>
      {options.length > 0 && (
        <div role="group" aria-label="Common values" className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-muted-foreground" aria-hidden="true">
            Presets
          </span>
          {options.map((option) => {
            const selected = ms === option.ms;
            return (
              <button
                key={option.literal}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                onClick={() => {
                  const nextUnit = displayUnit({ ms: option.ms, storedAs, min });
                  setUnit(nextUnit);
                  emit(option.ms, nextUnit);
                  onBlur?.();
                }}
                className={cn(
                  focusRing,
                  touchTarget,
                  controlHeightSm,
                  "whitespace-nowrap rounded border px-2.5 text-xs font-medium disabled:pointer-events-none disabled:opacity-50",
                  selected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border-strong bg-card text-foreground hover:bg-hover",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={id}
          type="number"
          min={0}
          step="any"
          inputMode="decimal"
          className="w-28"
          value={ms === undefined ? "" : amountIn({ ms, unit })}
          disabled={disabled}
          placeholder="0"
          invalid={showInvalid}
          aria-describedby={
            [props.ariaDescribedBy, boundsError ? messageId : undefined]
              .filter(Boolean)
              .join(" ") || undefined
          }
          onBlur={onBlur}
          onChange={(event) => {
            const raw = event.target.value;
            if (raw === "") {
              emit(undefined, unit);
              return;
            }
            const amount = Number(raw);
            if (!Number.isFinite(amount)) return;
            emit(Math.max(0, amount) * unitMs(unit), unit);
          }}
        />
        <Select
          value={unit}
          disabled={disabled}
          onValueChange={(next) => {
            // Radix can report "" (e.g. when its hidden native select is reset
            // inside a <form>); that is not a unit choice and must not wipe
            // the value.
            const nextUnit = editableUnitOf({ value: next, storedAs });
            if (nextUnit === undefined) return;
            setUnit(nextUnit);
            // Keep the typed amount and change its unit ("5" seconds -> "5" minutes).
            if (ms !== undefined) emit(amountIn({ ms, unit }) * unitMs(nextUnit), nextUnit);
          }}
        >
          <SelectTrigger className="w-32" aria-label={unitAriaLabel}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {units.map((u) => (
              <SelectItem key={u} value={u}>
                {DURATION_UNIT_LABELS[u].many}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {ms !== undefined &&
          !boundsError &&
          options.every((option) => option.ms !== ms) &&
          // The echo only earns its place when it says something the amount
          // and unit boxes do not ("90 minutes" -> "1 hour 30 minutes").
          formatDuration({ ms }) !== `${amountIn({ ms, unit })} ${DURATION_UNIT_LABELS[unit].many}` &&
          formatDuration({ ms }) !== `${amountIn({ ms, unit })} ${DURATION_UNIT_LABELS[unit].one}` && (
            <span className="text-xs text-muted-foreground">= {formatDuration({ ms })}</span>
          )}
      </div>
      {boundsError && (
        <p id={messageId} className="text-xs text-destructive">
          {boundsError}
        </p>
      )}
    </div>
  );
};

function unitMs(unit: DurationStorageUnit): number {
  return DURATION_UNIT_MS[unit];
}
