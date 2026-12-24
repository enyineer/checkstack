/**
 * Pure, DOM-free logic behind {@link DataTable}'s search + facet filtering.
 *
 * Before this existed, every list surface hand-rolled the same thing: a search
 * box, a row of "narrow by X" selects, a clear affordance, and a filtered-empty
 * state. A survey of the repo found 18 surfaces doing it outside `DataTable`
 * against 17 using only its built-in search, with SIX different renderings of
 * the same control and THREE different "show everything" sentinels. This module
 * is the one contract they collapse onto.
 *
 * Split out from the component so the state transitions, the URL round-trip and
 * the matching rules are unit-testable without rendering a table.
 */

import { compareSortValues, rowMatchesSearch } from "./helpers";
import type { StatusKind } from "@checkstack/common";

/**
 * The "no constraint" selection for a facet.
 *
 * Deliberately a reserved token rather than an empty string: Radix's `Select`
 * rejects `""` as an item value, which is why the surfaces that predated this
 * module each invented their own sentinel (`"any"`, `"__all__"`, `"all"`). It is
 * `"any"` and not `"all"` because `all` is a real domain value in at least one
 * facet already (an announcement visible to everyone), and a sentinel that
 * collides with a genuine option makes "show everything" indistinguishable from
 * "show only the public ones".
 */
export const ANY_FACET_VALUE = "any";

/** One selectable value of a facet. */
export interface DataTableFacetOption {
  value: string;
  label: string;
  /**
   * Semantic hue for this option when the facet renders as `pills`, drawn from
   * the one status model (`StatusKind`).
   *
   * Reserved for a dimension that genuinely IS a status: on a health surface,
   * green "Healthy" and red "Failing" are the product's vocabulary, and a
   * selected "Failing" that looks identical to a selected "Healthy" throws that
   * away. The hand-rolled pill group this replaced carried exactly this color,
   * and a shared control that cannot express it is one a team forks again.
   *
   * Leave it unset everywhere else - a neutral selected state is correct for a
   * dimension like "enabled/disabled" or a run's trigger, and coloring those
   * would dilute the statuses that mean something.
   */
  status?: StatusKind;
}

/**
 * The PRESENTATIONAL half of a facet: everything {@link DataTableFilterBar}
 * needs to render the control, and nothing about how a row is matched.
 *
 * Split out from {@link DataTableFacet} because a surface can legitimately own
 * the control while the facet model cannot apply it. The catalog browse filters
 * are the case that forced the split: a system belongs to SEVERAL groups and
 * carries SEVERAL metadata tags, and its health lives in a separate status map
 * keyed by id - none of which a single `value(row): string` can express, and the
 * same three controls also filter GROUPS, a different row type entirely. Such a
 * surface still wants the one shared bar, so it passes controls and keeps its
 * own matching; a `DataTable` that filters its own rows passes the full
 * {@link DataTableFacet}, which is a control too.
 */
export interface DataTableFacetControl {
  /**
   * Stable id. Doubles as the URL parameter name, so keep it short and
   * URL-safe (`status`, `severity`, `visibility`).
   */
  id: string;
  /**
   * What the filter narrows by, as a noun in the singular: `"Severity"`. The
   * control words the rest from it ("Any severity", "Filter by severity").
   * "All" is only for a scope switch ("All environments").
   */
  label: string;
  /** Selectable values, in display order. */
  options: readonly DataTableFacetOption[];
  /**
   * Render the control but refuse input - for a dimension that exists but whose
   * data source is not installed yet (the catalog's health filter before a
   * health source fills its slot).
   *
   * Preferred over dropping the facet from the array: a control that is visibly
   * present-but-unavailable, with a reason, tells the operator the capability
   * exists and what would unlock it, which an absent control cannot. Disabling
   * also keeps the facet's URL parameter declared, so a selection that arrives
   * on a shared link is preserved and still constrains rather than silently
   * widening the list.
   */
  disabled?: boolean;
  /** WHY the control is disabled, shown next to it. */
  disabledReason?: string;
  /**
   * How to render the control.
   *
   * - `"select"` (default) - a dropdown. Right for anything past a handful of
   *   options, and the only sane choice on a narrow viewport.
   * - `"pills"` - a segmented row of buttons, every option visible and one
   *   click away. Right for two or three short options that a reader benefits
   *   from seeing at a glance (enabled/disabled, a run status). Use it
   *   sparingly: a dozen pills is a worse dropdown.
   *
   * - `"search"` - a dropdown with a search field. Right for a list a reader
   *   would have to scroll (every check type, every system).
   *
   * All variants share the same state, sentinel and URL round-trip, so the
   * choice is purely presentational.
   */
  kind?: "select" | "pills" | "search";
  /** Extra classes for the select trigger (typically a width). */
  triggerClassName?: string;
}

/**
 * A "narrow the rows by one dimension" control, plus the accessor that reads a
 * row's value for comparison - the form {@link applyTableFilters} (and so
 * `DataTable`) can apply on its own.
 */
export interface DataTableFacet<TData> extends DataTableFacetControl {
  /**
   * The row's value for this facet, compared against the selection. Return a
   * value that appears in `options`; a row whose value matches nothing on offer
   * is simply never shown while that facet is constrained.
   */
  value: (row: TData) => string;
}

/**
 * The filter half of a column's contract, mirroring `sortValue`/`searchValue`:
 * providing `filterValue` is what makes a column filterable, with no separate
 * boolean flag. Declared on {@link DataTableColumn}; collected here because the
 * derivation is pure.
 */
export interface DataTableColumnFilter<TData> {
  /**
   * The row's value for this column's facet. Providing it is what makes the
   * column filterable.
   */
  filterValue?: (row: TData) => string;
  /**
   * The options to offer. Omit and they are DERIVED from the distinct values
   * present in the data, labeled by the raw value and sorted.
   *
   * Declare them when the raw values are not what a person should read
   * (`authenticated` -> "Authenticated only"), when the order carries meaning
   * (severity by impact, not alphabetically as critical/info/warning), or when
   * an option must stay on offer even though no row currently has it.
   */
  filterOptions?: readonly DataTableFacetOption[];
  /** Control shape; see {@link DataTableFacetControl.kind}. */
  filterKind?: "select" | "pills" | "search";
  /**
   * Label for the control. Defaults to the column's `header` when that is a
   * plain string, and to its `id` otherwise - so a column whose header is an
   * icon or an element needs this.
   */
  filterLabel?: string;
}

/**
 * The distinct values a column's accessor yields over the given rows, sorted
 * and labeled by the raw value.
 *
 * Derived from the FULL row set the table was handed, never from what is
 * currently visible: reading them off the filtered rows would let selecting one
 * option delete every other option, leaving no way back.
 */
export function deriveFacetOptions<TData>({
  rows,
  value,
}: {
  rows: readonly TData[];
  value: (row: TData) => string;
}): DataTableFacetOption[] {
  const seen = new Set<string>();
  for (const row of rows) {
    const raw = value(row);
    // An empty value is "not set", which the unconstrained option already
    // covers; offering it as a choice would read as a filter to blankness.
    if (raw.length > 0) seen.add(raw);
  }
  return [...seen]
    .toSorted((a, b) => compareSortValues(a, b))
    .map((raw) => ({ value: raw, label: raw }));
}

/**
 * Build facets from the columns that declare `filterValue`, in column order.
 *
 * This is the preferred way to filter a `DataTable`: the column already knows
 * how to read the row for `sortValue` and how to render it in `cell`, so
 * declaring the filter there too means the value is stated ONCE and the pill,
 * the sort and the filter cannot drift apart. The standalone `facets` prop
 * remains for a dimension no single column owns.
 */
export function columnDerivedFacets<TData>({
  columns,
  rows,
}: {
  columns: ReadonlyArray<
    DataTableColumnFilter<TData> & { id: string; header?: unknown }
  >;
  rows: readonly TData[];
}): DataTableFacet<TData>[] {
  const facets: DataTableFacet<TData>[] = [];
  for (const column of columns) {
    const value = column.filterValue;
    if (!value) continue;
    facets.push({
      id: column.id,
      label:
        column.filterLabel ??
        (typeof column.header === "string" ? column.header : column.id),
      options: column.filterOptions ?? deriveFacetOptions({ rows, value }),
      kind: column.filterKind,
      value,
    });
  }
  return facets;
}

/** The complete filter state of a table: free text plus a value per facet. */
export interface DataTableFilterState {
  /** Free-text search, matched against the columns' `searchValue`s. */
  query: string;
  /**
   * Selected value per facet id. A facet that is absent - or set to
   * {@link ANY_FACET_VALUE} - constrains nothing.
   */
  facets: Readonly<Record<string, string>>;
}

/** The unconstrained state: no query, every facet unset. */
export const EMPTY_TABLE_FILTERS: DataTableFilterState = {
  query: "",
  facets: {},
};

/** The selection for a facet, normalized to the sentinel when unset. */
export function selectedFacetValue(
  state: DataTableFilterState,
  facetId: string,
): string {
  return state.facets[facetId] ?? ANY_FACET_VALUE;
}

/** Is this selection an actual constraint (rather than "show everything")? */
export function isFacetConstrained(value: string | undefined): boolean {
  return value !== undefined && value !== ANY_FACET_VALUE && value.length > 0;
}

/**
 * Does anything currently narrow the list? Drives the Clear affordance and lets
 * a page tell "no rows match" apart from "there is nothing here yet".
 */
export function hasActiveTableFilters(state: DataTableFilterState): boolean {
  const { search, filters } = activeNarrowing({ state });
  return search || filters;
}

/** What narrows a list right now, so a button can name what it clears. */
export interface ActiveNarrowing {
  search: boolean;
  filters: boolean;
}

/** The {@link ActiveNarrowing} of a list's filter state. */
export function activeNarrowing({ state }: { state: DataTableFilterState }): ActiveNarrowing {
  return {
    search: state.query.trim().length > 0,
    filters: Object.values(state.facets).some((value) => isFacetConstrained(value)),
  };
}

/** "Clear search", "Clear filters" or "Clear search and filters". */
export function clearNarrowingLabel({ search, filters }: ActiveNarrowing): string {
  if (search && filters) return "Clear search and filters";
  return search ? "Clear search" : "Clear filters";
}

/**
 * Set one facet's selection. Choosing the unconstrained sentinel REMOVES the
 * key rather than storing it, so an unconstrained state always deep-equals
 * {@link EMPTY_TABLE_FILTERS} and serializes to no URL parameter at all.
 */
export function withFacetValue(
  state: DataTableFilterState,
  facetId: string,
  value: string,
): DataTableFilterState {
  const facets = { ...state.facets };
  if (isFacetConstrained(value)) {
    facets[facetId] = value;
  } else {
    delete facets[facetId];
  }
  return { ...state, facets };
}

/** Set the free-text query. */
export function withQuery(
  state: DataTableFilterState,
  query: string,
): DataTableFilterState {
  return { ...state, query };
}

/**
 * Read a facet's selection back as a DOMAIN value, by parsing it against the
 * schema that defines it.
 *
 * Facet state is stringly-typed because it round-trips through the URL and
 * through `<Select>`, but a server-side filter needs the narrow union its query
 * input declares. Parsing rather than casting means a hand-edited or stale link
 * yields `undefined` - "unconstrained" - instead of smuggling an unknown value
 * into a request.
 *
 * ```ts
 * const filters = useDataTableFilters({ facetIds: ["status"] });
 * const status = parsedFacetValue({
 *   filters: filters.state,
 *   facetId: "status",
 *   schema: AutomationStatusSchema,
 * });
 * ```
 */
export function parsedFacetValue<TValue>({
  filters,
  facetId,
  schema,
}: {
  filters: DataTableFilterState;
  facetId: string;
  schema: { safeParse: (value: unknown) => { success: boolean; data?: TValue } };
}): TValue | undefined {
  const raw = filters.facets[facetId];
  if (!isFacetConstrained(raw)) return undefined;
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

/**
 * Apply the search and every constrained facet. Facets are ANDed with each
 * other and with the search.
 *
 * A `disabled` facet still applies: disabling stops the operator CHANGING the
 * selection, it does not silently widen one that arrived on a shared link.
 *
 * Returns the SAME array reference when nothing is constrained, so a table with
 * idle filters does not invalidate downstream memoization on every render.
 */
export function applyTableFilters<TData>({
  rows,
  state,
  facets,
  searchAccessors,
}: {
  rows: TData[];
  state: DataTableFilterState;
  /**
   * Controls WITHOUT a `value` accessor are rendered but never applied here -
   * they name a dimension the caller narrows elsewhere (a server-side query
   * input). Applying them would be wrong twice over: there is nothing on the row
   * to compare, and the rows that arrived are already narrowed.
   */
  facets: ReadonlyArray<DataTableFacet<TData> | DataTableFacetControl>;
  searchAccessors: ReadonlyArray<(row: TData) => string>;
}): TData[] {
  const searchable = state.query.trim().length > 0 && searchAccessors.length > 0;
  const constrained = facets.filter(
    (facet): facet is DataTableFacet<TData> =>
      "value" in facet && isFacetConstrained(state.facets[facet.id]),
  );
  if (!searchable && constrained.length === 0) return rows;

  return rows.filter((row) => {
    if (
      searchable &&
      !rowMatchesSearch({ row, searchAccessors, query: state.query })
    ) {
      return false;
    }
    return constrained.every((facet) => facet.value(row) === state.facets[facet.id]);
  });
}

// ---------------------------------------------------------------------------
// URL round-trip
// ---------------------------------------------------------------------------

/** Parameter name for the free-text search. */
export const TABLE_QUERY_PARAM = "q";

/**
 * The URL parameter name for a facet (or the search). A `prefix` namespaces a
 * table's parameters so two filtered tables on one page cannot fight over `q`.
 */
export function filterParamKey({
  key,
  prefix,
}: {
  key: string;
  prefix?: string;
}): string {
  return prefix ? `${prefix}_${key}` : key;
}

/**
 * Read filter state out of the URL. Unknown facet ids and absent parameters are
 * ignored, so a hand-edited or stale link degrades to "less filtered" instead of
 * throwing or filtering on something the table cannot render a control for.
 */
export function parseTableFilters({
  params,
  facetIds,
  prefix,
}: {
  params: { get: (key: string) => string | null };
  facetIds: readonly string[];
  prefix?: string;
}): DataTableFilterState {
  const query = params.get(filterParamKey({ key: TABLE_QUERY_PARAM, prefix }));
  const facets: Record<string, string> = {};
  for (const id of facetIds) {
    const value = params.get(filterParamKey({ key: id, prefix }));
    if (isFacetConstrained(value ?? undefined)) {
      // Non-null by the guard above; `??` keeps the narrowing explicit.
      facets[id] = value ?? ANY_FACET_VALUE;
    }
  }
  return { query: query ?? "", facets };
}

/**
 * The parameter mutations for a filter state: key -> value, where an EMPTY
 * string means "remove this parameter". An unconstrained table therefore leaves
 * no parameters behind at all, so a default view has a clean URL.
 */
export function serializeTableFilters({
  state,
  facetIds,
  prefix,
}: {
  state: DataTableFilterState;
  facetIds: readonly string[];
  prefix?: string;
}): Record<string, string> {
  const out: Record<string, string> = {
    [filterParamKey({ key: TABLE_QUERY_PARAM, prefix })]: state.query,
  };
  for (const id of facetIds) {
    const value = state.facets[id];
    out[filterParamKey({ key: id, prefix })] = isFacetConstrained(value)
      ? // Constrained implies defined.
        (value ?? "")
      : "";
  }
  return out;
}
