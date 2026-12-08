import {
  SIGNALS_FILTER_KEYS,
  SIGNALS_FILTER_LABELS,
  type SignalsFilterKey,
  type SignalsFilterOptions,
  type SignalsFilters,
  type SignalsFiltersPatch,
} from "@checkstack/telemetry-common";

/** One chip of the filter row. */
export interface SignalsChip {
  /** Stable React key. */
  id: string;
  filterKey: SignalsFilterKey;
  /** The raw value (removed by `removeChipPatch`). */
  value: string;
  /** "Stream: checkout-api" */
  label: string;
}

function optionLabel({
  options,
  filterKey,
  value,
}: {
  options: SignalsFilterOptions;
  filterKey: SignalsFilterKey;
  value: string;
}): string {
  return (
    options[filterKey]?.find((option) => option.value === value)?.label ?? value
  );
}

/**
 * The chips to show for the current filters, restricted to the keys the active
 * tab honours, labelled with the names the tab reported (falling back to the
 * raw value, e.g. a system id before its name has loaded).
 */
export function buildSignalsChips({
  filters,
  supported,
  options,
}: {
  filters: SignalsFilters;
  supported: readonly SignalsFilterKey[];
  options: SignalsFilterOptions;
}): SignalsChip[] {
  const chips: SignalsChip[] = [];
  for (const filterKey of SIGNALS_FILTER_KEYS) {
    if (!supported.includes(filterKey)) continue;
    const raw = filters[filterKey];
    const values = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
    for (const value of values) {
      chips.push({
        id: `${filterKey}:${value}`,
        filterKey,
        value,
        label: `${SIGNALS_FILTER_LABELS[filterKey]}: ${optionLabel({ options, filterKey, value })}`,
      });
    }
  }
  return chips;
}

/** The patch that removes one chip. */
export function removeChipPatch({
  filters,
  chip,
}: {
  filters: SignalsFilters;
  chip: Pick<SignalsChip, "filterKey" | "value">;
}): SignalsFiltersPatch {
  const raw = filters[chip.filterKey];
  if (Array.isArray(raw)) {
    return { [chip.filterKey]: raw.filter((value) => value !== chip.value) };
  }
  return { [chip.filterKey]: undefined };
}

/** The patch that adds a value for a key (appends to multi-value keys). */
export function addFilterPatch({
  filters,
  filterKey,
  value,
}: {
  filters: SignalsFilters;
  filterKey: SignalsFilterKey;
  value: string;
}): SignalsFiltersPatch {
  const raw = filters[filterKey];
  if (Array.isArray(raw)) return { [filterKey]: [...raw, value] };
  return { [filterKey]: value };
}

/**
 * Keys the "Add filter" menu offers: supported by the tab, and not already set
 * when single-valued.
 */
export function addableFilterKeys({
  filters,
  supported,
}: {
  filters: SignalsFilters;
  supported: readonly SignalsFilterKey[];
}): SignalsFilterKey[] {
  return SIGNALS_FILTER_KEYS.filter((filterKey) => {
    if (!supported.includes(filterKey)) return false;
    const raw = filters[filterKey];
    return Array.isArray(raw) || raw === undefined;
  });
}
