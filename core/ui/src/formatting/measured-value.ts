import { measuredValueText, type MeasuredValue } from "@checkstack/common";
import { formatDateTime } from "./date";

/**
 * A measured value (`MeasuredValue` from `@checkstack/common`) for the screen:
 * a time follows the viewer's clock and time zone.
 */
export function formatMeasuredValue({ value }: { value: MeasuredValue | string }): string {
  return measuredValueText({ value, formatTime: (at) => formatDateTime(at) });
}
