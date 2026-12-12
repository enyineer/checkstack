import type { FieldKindValue } from "@checkstack/common";
import type { FieldRendererProps } from "@checkstack/frontend-api";
import type { telemetrySampleRateKind } from "@checkstack/telemetry-common";
import { NumberInput } from "@checkstack/ui";
import { fractionToPercent, percentToFraction } from "../lib/sample-rate.logic";

type SampleRate = FieldKindValue<typeof telemetrySampleRateKind>;

export interface SampleRateInputProps {
  id?: string;
  /** The stored fraction (0 to 1). */
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  disabled?: boolean;
  invalid?: boolean;
  "aria-describedby"?: string;
}

/** A sample rate stored as a fraction (0 to 1), edited as a percentage. */
export function SampleRateInput({ value, onChange, ...rest }: SampleRateInputProps) {
  return (
    <NumberInput
      {...rest}
      value={value === undefined ? undefined : fractionToPercent(value)}
      onChange={(percent) =>
        onChange(percent === undefined ? undefined : percentToFraction(percent))
      }
      min={0}
      max={100}
      unit="%"
    />
  );
}

/** The renderer of every `field.custom(telemetrySampleRateKind)` field. */
export function SampleRateField({
  id,
  value,
  onChange,
  disabled,
  invalid,
  errorId,
}: FieldRendererProps<SampleRate>) {
  return (
    <SampleRateInput
      id={id}
      value={value}
      onChange={onChange}
      disabled={disabled}
      invalid={invalid}
      aria-describedby={errorId}
    />
  );
}
