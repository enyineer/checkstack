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
  /** "Stream: checkout-api" (plain text, for the accessible name). */
  label: string;
  /**
   * Set when the chip's value is an identifier that IS the content (a trace id):
   * the chip renders `prefix` plus the short id through `IdText`.
   */
  idDisplay?: { prefix: string; shortId: string };
}

/** Filter keys whose value is a record id: shown by name, never raw. */
const NAMED_RECORD_KEYS: ReadonlySet<SignalsFilterKey> = new Set(["system", "stream"]);
/** Filter keys whose value is an identifier to quote (shown as a short id via IdText). */
const IDENTIFIER_KEYS: ReadonlySet<SignalsFilterKey> = new Set(["trace"]);
const SHORT_ID_LENGTH = 8;

function optionLabel({
  options,
  filterKey,
  value,
}: {
  options: SignalsFilterOptions;
  filterKey: SignalsFilterKey;
  value: string;
}): string {
  const known = options[filterKey]?.find((option) => option.value === value)?.label;
  if (known !== undefined) return known;
  // A system or stream is a record: its id is never the label. While the names
  // have not loaded show a neutral placeholder, once they have say it is unknown.
  if (NAMED_RECORD_KEYS.has(filterKey)) {
    if (options[filterKey] === undefined) return "…";
    return filterKey === "system" ? "Unknown system" : "Unknown stream";
  }
  return value;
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
      if (IDENTIFIER_KEYS.has(filterKey)) {
        const shortId = value.slice(0, SHORT_ID_LENGTH);
        chips.push({
          id: `${filterKey}:${value}`,
          filterKey,
          value,
          label: `${SIGNALS_FILTER_LABELS[filterKey]} ${shortId}`,
          idDisplay: { prefix: SIGNALS_FILTER_LABELS[filterKey], shortId },
        });
        continue;
      }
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
