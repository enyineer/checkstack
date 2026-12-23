import type * as React from "react";
import type { SortValue } from "./helpers";
import type { ListView } from "./DataTableFilterBar";
import type { ListColumns, ListNoun } from "./list-columns";
import type { ColumnPriority } from "./table-layout.logic";
import type {
  DataTableColumnFilter,
  DataTableFacet,
  DataTableFacetControl,
  DataTableFilterState,
} from "./facets.logic";

/**
 * A column of a list that still draws its own card (`renderMobileCard`). New
 * lists describe their columns by what they are, see {@link ListColumns}.
 */
export interface DataTableColumn<TData>
  extends DataTableColumnFilter<TData> {
  /** Stable, unique column id. Doubles as the facet's URL parameter name. */
  id: string;
  /** Header content. Rendered inside the clickable sort button when sortable. */
  header: React.ReactNode;
  /** Renders the cell for a row. */
  cell: (row: TData) => React.ReactNode;
  /**
   * Provide to make the header click-to-sort (ascending -> descending ->
   * unsorted). Strings sort locale-aware/case-insensitive, numbers sort
   * numerically, `null`/`undefined` sort last. Omit for non-sortable columns
   * (chips, action clusters, ...).
   */
  sortValue?: (row: TData) => SortValue;
  /**
   * Provide to include this column's text in the global search box. Omit for
   * columns with no meaningful text to match.
   */
  searchValue?: (row: TData) => string;
  /**
   * Let this column absorb the table's spare width and ELLIPSIZE overflowing
   * content instead of letting one long value force the whole table to scroll
   * horizontally. The `<td>`/`<th>` get `max-width: 0`, so with the table at
   * `w-full` the column shrinks to the space the other columns leave, and its
   * content clips. The cell's own text must still carry `truncate` (single
   * line) inside a `min-w-0` box for the ellipsis to show. Use for a free-text
   * column (a name / description) that can be arbitrarily long.
   */
  truncate?: boolean;
  /**
   * The column's width as a CSS length (`"14rem"`). Use this, not a `w-*`
   * class in `headClassName`: the table reads it to know which columns fit. A
   * column without one is flexible and takes the spare width.
   */
  width?: string;
  /** Extra class names for the `<th>` (e.g. text alignment). */
  headClassName?: string;
  /** Extra class names for the `<td>`. */
  cellClassName?: string;
  /**
   * When the table gets narrow, `low` columns disappear first, then `medium`
   * ones. Default `high`: the column stays.
   */
  priority?: ColumnPriority;
}

interface DataTableBaseProps<TData, TView extends string> {
  /** The full row set (unfiltered, unsorted). */
  data: TData[];
  /**
   * What the list holds. It words "No systems match", the search box and the
   * accessible name of the table.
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
  /** Placeholder for the search box. Default "Search {plural}". */
  searchPlaceholder?: string;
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
  /** Initial sort. */
  defaultSort?: { columnId: string; direction: "asc" | "desc" };
  /** Called when a row is clicked (e.g. to open a detail drawer). */
  onRowClick?: (row: TData) => void;
  /**
   * Per-row presentation and behaviour. Return `selected` for the selected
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
   * {plural} match" with "Clear filters".
   */
  emptyState?: React.ReactNode;
  /**
   * One sentence under "No {plural} match", when something besides the filters
   * hides rows: "Resolved incidents are hidden."
   */
  noResultsHint?: string;
  /**
   * Wrap the table in an opaque, bordered `bg-card` surface. Defaults to
   * `true` - this is the readable, non-transparent panel look.
   */
  surface?: boolean;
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

export type DataTableProps<
  TData,
  TView extends string = string,
> = DataTableBaseProps<TData, TView> &
  (
    | {
        /** The columns by what they are; see {@link ListColumns}. */
        columns: ListColumns<TData>;
        /** Checkboxes, with "select all" in both layouts. */
        selection?: ListSelection<TData>;
        renderMobileCard?: never;
      }
    | {
        /** Columns in display order, for a list that draws its own card. */
        columns: readonly DataTableColumn<TData>[];
        selection?: never;
        /**
         * The row as a card, shown when the table does not fit. Without it the
         * table scrolls sideways.
         */
        renderMobileCard?: (row: TData) => React.ReactNode;
      }
  );
