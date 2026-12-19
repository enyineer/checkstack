import type { FieldKindValue } from "@checkstack/common";
import type { FieldRendererProps } from "@checkstack/frontend-api";
import type { anomalyRelativeChangeKind } from "@checkstack/anomaly-common";
import { NumberInput } from "@checkstack/ui";
import { fractionToPercent, percentToFraction } from "./relativeChange.logic";

type RelativeChange = FieldKindValue<typeof anomalyRelativeChangeKind>;

/**
 * The renderer of every `field.custom(anomalyRelativeChangeKind)` field: a
 * relative change floor stored as a fraction of the baseline, edited as a
 * percentage (150% is allowed: a value may have to more than double).
 */
export function RelativeChangeField({
  id,
  value,
  onChange,
  disabled,
  invalid,
  errorId,
}: FieldRendererProps<RelativeChange>) {
  return (
    <NumberInput
      id={id}
      value={value === undefined ? undefined : fractionToPercent(value)}
      onChange={(percent) =>
        onChange(percent === undefined ? undefined : percentToFraction(percent))
      }
      min={0}
      optional
      unit="%"
      disabled={disabled}
      invalid={invalid}
      aria-describedby={errorId}
    />
  );
}
