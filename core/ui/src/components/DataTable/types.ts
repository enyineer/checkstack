import type * as React from "react";
import type { ListView } from "./DataTableFilterBar";
import type { ListColumns, ListNoun } from "./list-columns";
import type {
  DataTableFacet,
  DataTableFacetControl,
  DataTableFilterState,
} from "./facets.logic";

export interface DataTableProps<TData, TView extends string = string> {
  /** The full row set (unfiltered, unsorted). */
  data: TData[];
  /** The columns by what they are; see {@link ListColumns}. */
  columns: ListColumns<TData>;
  /**
   * What the list holds. It words the search box ("Search systems"), the count
   * ("12 systems"), "No systems match" and the accessible name of the table.
   */
  noun: ListNoun;
  /** Stable id for a row (used as the React key and for sort stability). */
  getRowId: (row: TData) => string;
  /**
   * Show the global search box. Defaults to `true` when any column declares a
   * `searchValue`, `false` otherwise.
   */
  searchable?: boolean;
  /**
   * Which part of the list is shown, always the first control above the table.
   * The page header has no place for it.
   */
  view?: ListView<TView>;
  /**
   * Something outside the table narrows the rows (a system in the URL, filters
   * the page draws itself), so an empty `data` means "nothing matches", not
   * "nothing exists". Pass `onClearFilters` to offer the way back.
   */
  narrowed?: boolean;
  /**
   * "Narrow by one dimension" selects for a dimension NO SINGLE COLUMN owns -
   * one matching several values per row, or a SERVER-APPLIED one that narrows
   * the query rather than the rows.
   *
   * A control with no `value` accessor is rendered but not applied: it names a
   * dimension you narrow yourself (by feeding the selection into a query input),
   * and the rows that arrive are already scoped. This keeps such a control in
   * the table's own bar instead of forcing the page to render a second one.
   *
   * Prefer declaring `filterValue` on the column when a column DOES own the
   * dimension: the column already reads the row for `sortValue` and renders it
   * in `cell`, so filtering there too states the value once and keeps the three
   * from drifting. Column-derived facets render first, in column order,
   * followed by these.
   */
  facets?: ReadonlyArray<DataTableFacet<TData> | DataTableFacetControl>;
  /**
   * Controlled filter state. Pair with {@link DataTableProps.onFiltersChange}.
   *
   * Omit and the table owns the state internally, which is right for a simple
   * table. Supply it - normally from `useDataTableFilters`, which persists to
   * the URL - when the state has to be observable: to put a filtered view in a
   * shareable link, or because the page must know whether rows are hidden (to
   * gate reorder controls, or to render its own empty state).
   */
  filters?: DataTableFilterState;
  onFiltersChange?: (next: DataTableFilterState) => void;
  /**
   * Reset handler behind the Clear button. Defaults to clearing the table's own
   * state; supply it when the state is controlled.
   */
  onClearFilters?: () => void;
  /**
   * Offer sorting. Default `true`. Turn it off when `data` is one page of a
   * longer list, where sorting would only order that page.
   */
  sortable?: boolean;
  /** Checkboxes, with "select all" in both layouts. */
  selection?: ListSelection<TData>;
  /** Initial sort. */
  defaultSort?: { columnId: string; direction: "asc" | "desc" };
  /** Called when a row is clicked (e.g. to open a detail drawer). */
  onRowClick?: (row: TData) => void;
  /**
   * Per-row presentation and behavior. Return `selected` for the selected
   * highlight, plus any standard row attributes (`className`, `role`,
   * `tabIndex`, `aria-current`, `onKeyDown`, ...) - these are spread onto the
   * `<tr>`, so an interactive master-detail table keeps full keyboard/ARIA
   * support that `onRowClick` alone cannot express. Attributes you return win
   * over the defaults (e.g. a returned `onClick` overrides `onRowClick`).
   */
  getRowProps?: (
    row: TData,
  ) => { selected?: boolean } & React.HTMLAttributes<HTMLTableRowElement>;
  /**
   * Extra content shown in the toolbar, RIGHT-ALIGNED away from the filters.
   * For actions - an "Add" button, an export - not for filtering: a filter
   * pushed over here reads as unrelated to the controls it belongs with.
   */
  toolbar?: React.ReactNode;
  /**
   * Extra controls appended INSIDE the filter row, beside the facets - a date
   * range, a density toggle, or a boolean that widens the list ("Show
   * resolved") and so cannot be a facet.
   */
  filterExtras?: React.ReactNode;
  /**
   * Shown when there is no row at all: what the thing is and how to get the
   * first one. When a filter hides the rows, the table shows its own "No
   * {plural} match" with a button that clears what is active.
   */
  emptyState?: React.ReactNode;
  /**
   * One sentence under "No {plural} match", when something besides the filters
   * hides rows: "Resolved incidents are hidden."
   */
  noResultsHint?: string;
  /**
   * The panel around the table.
   * - `true` (default): its own opaque, bordered `bg-card` surface.
   * - `false`: none, because it stands inside a section or card WITH padding.
   *   Search bar, table and cards line up with the rest of that section.
   * - `"flush"`: none, because it fills a card WITHOUT padding from edge to
   *   edge. The search bar and the cards bring their own distance.
   */
  surface?: boolean | "flush";
  /**
   * Use a fixed table layout: column widths come from each column's `width`
   * instead of the cell contents. Set it when
   * several tables are stacked (one per group) so their columns line up.
   */
  fixedLayout?: boolean;
  /** Extra class names for the outer wrapper. */
  className?: string;
}

/** Rows the reader can tick, for an action on several at once. */
export interface ListSelection<TData> {
  selected: ReadonlySet<string>;
  onSelectedChange: (selected: Set<string>) => void;
  /** Rows the reader may not change have no checkbox. Default: every row. */
  canSelect?: (row: TData) => boolean;
}
