import {
  DURATION_STORAGE_UNITS,
  DURATION_UNIT_MS,
  bestDurationUnit,
  formatDuration,
  msToStoredDuration,
  parseDurationLiteral,
  storedDurationToMs,
  type DurationObject,
  type DurationStorage,
  type DurationStorageUnit,
} from "@checkstack/common";

/**
 * The units a person may type a duration in, for a given storage. A number
 * stored in seconds can be typed in seconds up to days; milliseconds also
 * allow ms; the object form only knows seconds, minutes and hours. With a
 * `min` bound, units too fine to matter are dropped: a unit is offered only
 * when the next coarser unit is larger than the minimum (a window of at least
 * one minute is never typed in milliseconds or seconds).
 */
export function editableUnits({
  storedAs,
  min,
}: {
  storedAs: DurationStorage;
  min?: string;
}): DurationStorageUnit[] {
  const all: DurationStorageUnit[] =
    storedAs === "object"
      ? ["s", "min", "h"]
      : DURATION_STORAGE_UNITS.slice(DURATION_STORAGE_UNITS.indexOf(storedAs));
  const minMs = min === undefined ? undefined : parseDurationLiteral(min);
  if (minMs === undefined) return all;
  const kept = all.filter((_unit, index) => {
    const coarser = all[index + 1];
    return coarser === undefined || DURATION_UNIT_MS[coarser] > minMs;
  });
  return kept.length > 0 ? kept : all;
}

/** `value` as an editable unit of the storage, or undefined when it is not one. */
export function editableUnitOf({
  value,
  storedAs,
}: {
  value: string;
  storedAs: DurationStorage;
}): DurationStorageUnit | undefined {
  return editableUnits({ storedAs }).find((unit) => unit === value);
}

/** The smallest editable unit of a storage. */
export function smallestUnit({ storedAs }: { storedAs: DurationStorage }): DurationStorageUnit {
  return storedAs === "object" ? "s" : storedAs;
}

/**
 * The unit to SHOW a stored value in: the largest whole editable unit, or the
 * smallest editable unit for an empty value.
 */
export function displayUnit({
  ms,
  storedAs,
  min,
}: {
  ms: number | undefined;
  storedAs: DurationStorage;
  /** The input's minimum, which drops units too fine to offer. */
  min?: string;
}): DurationStorageUnit {
  const units = editableUnits({ storedAs, min });
  const smallest = units[0];
  if (ms === undefined) return storedAs === "object" ? "min" : smallest;
  const best = bestDurationUnit({ ms, smallest });
  if (units.includes(best)) return best;
  // Finer than every offered unit (a min bound dropped it): the finest offered.
  return DURATION_UNIT_MS[best] < DURATION_UNIT_MS[smallest] ? smallest : (units.at(-1) ?? smallest);
}

/** The amount shown in the number input for `ms` in `unit`. */
export function amountIn({
  ms,
  unit,
}: {
  ms: number;
  unit: DurationStorageUnit;
}): number {
  const amount = ms / DURATION_UNIT_MS[unit];
  return Math.round(amount * 1000) / 1000;
}

/**
 * Turn what the person typed (an amount in a unit) into the stored value.
 * `undefined` clears the field. The object form keeps whole seconds.
 */
export function storedFromInput({
  amount,
  unit,
  storedAs,
}: {
  amount: number | undefined;
  unit: DurationStorageUnit;
  storedAs: DurationStorage;
}): number | DurationObject | undefined {
  if (amount === undefined || !Number.isFinite(amount)) return undefined;
  return msToStoredDuration({ ms: amount * DURATION_UNIT_MS[unit], storedAs });
}

/** Read the stored value as milliseconds. */
export function msFromStored({
  value,
  storedAs,
}: {
  value: unknown;
  storedAs: DurationStorage;
}): number | undefined {
  return storedDurationToMs({ value, storedAs });
}

/** The bounds problem of a value, worded for people, or `undefined` when in range. */
export function durationBoundsError({
  ms,
  min,
  max,
}: {
  ms: number | undefined;
  min?: string;
  max?: string;
}): string | undefined {
  if (ms === undefined) return undefined;
  const minMs = min === undefined ? undefined : parseDurationLiteral(min);
  const maxMs = max === undefined ? undefined : parseDurationLiteral(max);
  if (minMs !== undefined && ms < minMs) {
    return `Must be at least ${formatDuration({ ms: minMs })}.`;
  }
  if (maxMs !== undefined && ms > maxMs) {
    return `Must be at most ${formatDuration({ ms: maxMs })}.`;
  }
  return undefined;
}

/** A preset literal as a button label and its value in milliseconds. */
export function presetOptions({
  presets,
}: {
  presets: readonly string[] | undefined;
}): Array<{ literal: string; ms: number; label: string }> {
  const out: Array<{ literal: string; ms: number; label: string }> = [];
  for (const literal of presets ?? []) {
    const ms = parseDurationLiteral(literal);
    if (ms === undefined) continue;
    out.push({ literal, ms, label: literal.replace(/(\d)min$/, "$1m") });
  }
  return out;
}
