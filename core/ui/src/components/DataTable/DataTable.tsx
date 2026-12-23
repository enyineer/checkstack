import * as React from "react";
import {
  type ColumnDef,
  type SortingState,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { cn, focusRing, touchTarget } from "../../utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../Table";
import { compareSortValues, toSortValue } from "./helpers";
import { tableMinWidth } from "./table-min-width";
import { isOwnControl } from "../ownControl";
import { hasRowActions } from "../RowActions";
import { DataTableFilterBar } from "./DataTableFilterBar";
import {
  EMPTY_TABLE_FILTERS,
  applyTableFilters,
  columnDerivedFacets,
  hasActiveTableFilters,
  type DataTableFilterState,
} from "./facets.logic";
import { CardListControls, type ListSort } from "./CardListControls";
import { ListCard } from "./ListCard";
import { drawnColumns, selectionView, type DrawnColumn } from "./drawn-columns";
import type { ListColumns } from "./list-columns";
import { columnWidthPx } from "./table-layout.logic";
import { NAME_CELL_ATTRIBUTE, useListLayout } from "./useListLayout";
import { EmptyState } from "../EmptyState";
import { NoResultsState } from "../NoResultsState";
import type { DataTableColumn, DataTableProps } from "./types";

export type { DataTableColumn, DataTableProps } from "./types";
export type { SortValue } from "./helpers";

/** Empty, frozen default so an unfiltered table allocates no facet array. */
const NO_FACETS: readonly [] = [];

/**
 * The name takes the spare room (`w-full`, which a width would beat). It would
 * squeeze the others to their longest word, so with slots a declared width is
 * also the least a column gets.
 */
function headStyle<TData>({
  column,
  slots,
}: {
  column: DrawnColumn<TData>;
  slots: boolean;
}): React.CSSProperties | undefined {
  if (!column.width || column.isName) return undefined;
  return { width: column.width, minWidth: slots ? column.width : undefined };
}

/** The columns come as slots by meaning, not as a list in display order. */
function isListColumns<TData>(
  columns: ListColumns<TData> | readonly DataTableColumn<TData>[],
): columns is ListColumns<TData> {
  return "name" in columns;
}

/**
 * The one component for every list. Describe the columns by what they are
 * ({@link ListColumns}) and name what the list holds (`noun`); the table does
 * the rest:
 *
 * - It looks at its OWN width, not the screen's. Low-priority columns go first,
 *   then rows become cards. A list never scrolls sideways.
 * - The row above it is always: view switch, search, filters, "Clear filters".
 *   Without a single row there is nothing to search, so only what could bring
 *   rows back stays (the view switch, `filterExtras`).
 * - A filter that matches nothing says "No systems match" and offers the way
 *   back; a list without rows shows `emptyState`.
 * - Column headers sort, from two rows up.
 */
export function DataTable<TData, TView extends string = string>({
  data,
  columns,
  noun,
  getRowId,
  searchable,
  searchPlaceholder = `Search ${noun.plural}`,
  view,
  narrowed = false,
  sortable = true,
  selection,
  facets = NO_FACETS,
  filters,
  onFiltersChange,
  onClearFilters,
  defaultSort,
  onRowClick,
  getRowProps,
  renderMobileCard,
  toolbar,
  filterExtras,
  emptyState,
  noResultsHint,
  surface = true,
  fixedLayout = false,
  className,
}: DataTableProps<TData, TView>): React.ReactElement {
  const [sorting, setSorting] = React.useState<SortingState>(
    defaultSort
      ? [{ id: defaultSort.columnId, desc: defaultSort.direction === "desc" }]
      : [],
  );

  // Controlled/uncontrolled: the internal state is always declared (stable hook
  // order) and simply goes unread when the caller supplies `filters`.
  const [ownFilters, setOwnFilters] = React.useState<DataTableFilterState>(
    EMPTY_TABLE_FILTERS,
  );
  const activeFilters = filters ?? ownFilters;
  const setFilters = React.useCallback(
    (next: DataTableFilterState) => {
      if (onFiltersChange) onFiltersChange(next);
      else setOwnFilters(next);
    },
    [onFiltersChange],
  );
  const clearFilters = React.useCallback(() => {
    if (onClearFilters) onClearFilters();
    else setFilters(EMPTY_TABLE_FILTERS);
  }, [onClearFilters, setFilters]);

  const list = isListColumns(columns) ? columns : undefined;
  // Sorting, searching and filtering read the same columns in both forms.
  const dataColumns = React.useMemo<readonly DrawnColumn<TData>[]>(
    () =>
      isListColumns(columns) ? drawnColumns({ columns, showActions: false }) : columns,
    [columns],
  );

  const searchAccessors = React.useMemo(
    () => dataColumns.flatMap((c) => (c.searchValue ? [c.searchValue] : [])),
    [dataColumns],
  );
  const filtersActive = hasActiveTableFilters(activeFilters);
  // No row, and nothing that hides one: there is nothing to search or filter.
  const isEmpty = data.length === 0 && !filtersActive && !narrowed;
  const showSearch = !isEmpty && (searchable ?? searchAccessors.length > 0);
  // One row has no order.
  const canSort = sortable && data.length > 1;

  // Columns that declare `filterValue` become facets, in column order, ahead of
  // any the caller passed explicitly. Derived from the FULL `data` so an option
  // list stays stable no matter what is currently filtered out.
  const allFacets = React.useMemo(() => {
    const derived = columnDerivedFacets({ columns: dataColumns, rows: data });
    return derived.length > 0 ? [...derived, ...facets] : facets;
  }, [dataColumns, data, facets]);

  const filteredData = React.useMemo(
    () =>
      applyTableFilters({
        rows: data,
        state: activeFilters,
        facets: allFacets,
        searchAccessors,
      }),
    [data, activeFilters, allFacets, searchAccessors],
  );

  const tableColumns = React.useMemo<ColumnDef<TData>[]>(
    () =>
      dataColumns.map((col) => {
        const sortValue = col.sortValue;
        if (sortValue) {
          return {
            id: col.id,
            accessorFn: (row: TData) => sortValue(row) ?? undefined,
            enableSorting: true,
            sortUndefined: "last",
            sortingFn: (a, b, columnId) =>
              compareSortValues(
                toSortValue(a.getValue(columnId)),
                toSortValue(b.getValue(columnId)),
              ),
          } satisfies ColumnDef<TData>;
        }
        return { id: col.id, enableSorting: false } satisfies ColumnDef<TData>;
      }),
    [dataColumns],
  );

  const table = useReactTable({
    data: filteredData,
    columns: tableColumns,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const rows = table.getRowModel().rows;

  const originals = React.useMemo(() => rows.map((row) => row.original), [rows]);
  const ticks = selection && selectionView({ selection, rows: originals, getRowId });

  const allColumns: readonly DrawnColumn<TData>[] = list
    ? drawnColumns({
        columns: list,
        selection: ticks,
        showActions: originals.some((row) => hasRowActions(list.actions?.(row))),
      })
    : dataColumns;

  const hasCards = list !== undefined || renderMobileCard !== undefined;
  const nameColumn = allColumns.find((col) => col.isName);
  const { ref: rootRef, layout } = useListLayout({
    columns: allColumns,
    cards: hasCards,
    nameWidth: nameColumn ? columnWidthPx(nameColumn) : 0,
    rows,
  });
  const visibleColumns = allColumns.filter((col) => !layout.hidden.includes(col.id));
  const minWidth = list ? undefined : tableMinWidth({ columns: visibleColumns, fixedLayout });

  const headerRow = (
    <TableRow>
      {visibleColumns.map((col) => {
        const canSortColumn = canSort && col.sortValue !== undefined;
        const column = canSortColumn ? table.getColumn(col.id) : undefined;
        const sorted = column?.getIsSorted() ?? false;
        return (
          <TableHead
            key={col.id}
            className={cn(col.truncate && "w-full max-w-0", col.headClassName)}
            style={headStyle({ column: col, slots: list !== undefined })}
            {...(col.isName ? { [NAME_CELL_ATTRIBUTE]: "" } : {})}
            aria-sort={
              sorted === "asc"
                ? "ascending"
                : sorted === "desc"
                  ? "descending"
                  : undefined
            }
          >
            {canSortColumn ? (
              <button
                type="button"
                onClick={(event) => column?.getToggleSortingHandler()?.(event)}
                className={cn("-ml-1 inline-flex items-center gap-1 text-left [&_svg]:shrink-0 rounded px-1 py-0.5 font-medium transition-colors hover:text-foreground", focusRing, touchTarget)}
              >
                {col.header}
                {sorted === "asc" ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : sorted === "desc" ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronsUpDown className="h-3.5 w-3.5 opacity-40" />
                )}
              </button>
            ) : (
              col.header
            )}
          </TableHead>
        );
      })}
    </TableRow>
  );

  const bodyRows = rows.map((row) => {
    const { selected, className: rowClassName, ...rowRest } =
      getRowProps?.(row.original) ?? {};
    return (
      <TableRow
        key={row.id}
        data-state={selected || ticks?.isSelected(row.original) ? "selected" : undefined}
        className={cn(onRowClick && "cursor-pointer", rowClassName)}
        onClick={
          onRowClick
            ? (event) => {
                // A click on a control inside the row (a link, a button, a
                // checkbox) keeps its own meaning; the row opens only from
                // its empty space.
                if (!isOwnControl({ event })) onRowClick(row.original);
              }
            : undefined
        }
        tabIndex={onRowClick ? 0 : undefined}
        onKeyDown={
          onRowClick
            ? (event) => {
                // Only the row itself: Enter on a nested button/link keeps its own meaning.
                if (event.target === event.currentTarget && event.key === "Enter") {
                  onRowClick(row.original);
                }
              }
            : undefined
        }
        {...rowRest}
      >
        {visibleColumns.map((col) => (
          <TableCell
            key={col.id}
            className={cn(col.truncate && "w-full max-w-0", col.cellClassName)}
          >
            {col.cell(row.original)}
          </TableCell>
        ))}
      </TableRow>
    );
  });

  const shownFacets = isEmpty ? NO_FACETS : allFacets;
  const showFilterBar =
    view !== undefined || showSearch || shownFacets.length > 0 || filterExtras !== undefined;

  // Sorting from a card list: the same columns the header would offer.
  const sortOptions = canSort
    ? dataColumns.flatMap((col) =>
        col.sortValue && typeof col.header === "string" && col.header !== ""
          ? [{ id: col.id, label: col.header }]
          : [],
      )
    : [];
  const [activeSort] = sorting;
  const sort: ListSort = activeSort && {
    columnId: activeSort.id,
    descending: activeSort.desc,
  };

  // `surface={false}` means the table is nested in someone else's opaque panel
  // (a Card with `p-0` content), so it is full-bleed to that panel's edges.
  // Its toolbar then has to carry its own inset and a separating rule, or the
  // search box sits flush against the card's border. With its own surface the
  // toolbar is a free-standing row and the wrapper's gap is the right spacing.
  const inset = !surface;
  const label = noun.plural.charAt(0).toUpperCase() + noun.plural.slice(1);

  return (
    <div
      ref={rootRef}
      // For tests. "fits": it has cards, so it must never scroll sideways.
      data-list={hasCards ? "fits" : "scrolls"}
      className={cn("space-y-3", className)}
    >
      {(showFilterBar || toolbar) && (
        <div
          className={cn(
            "flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between",
            inset && "border-b border-border px-4 py-3",
          )}
        >
          {showFilterBar ? (
            <DataTableFilterBar
              view={view}
              filters={activeFilters}
              onFiltersChange={setFilters}
              facets={shownFacets}
              searchable={showSearch}
              searchPlaceholder={searchPlaceholder}
              // Only offer Clear once there is more than a search box to clear:
              // an empty search box is self-evidently already cleared.
              // "No services match" brings its own button; one is enough.
              onClear={shownFacets.length > 0 && rows.length > 0 ? clearFilters : undefined}
              className="min-w-0 flex-1"
            >
              {filterExtras}
            </DataTableFilterBar>
          ) : (
            <div />
          )}
          {toolbar && (
            <div className="flex shrink-0 items-center gap-2">{toolbar}</div>
          )}
        </div>
      )}

      {isEmpty ? (
        (emptyState ?? <EmptyState title={`No ${noun.plural}`} embedded={inset} />)
      ) : rows.length === 0 ? (
        <NoResultsState
          resource={noun.plural}
          hint={noResultsHint}
          embedded={inset}
          onClear={filtersActive || onClearFilters ? clearFilters : undefined}
        />
      ) : layout.kind === "cards" ? (
        <div className={cn("@container space-y-2", inset && "px-4 pb-4")}>
          <CardListControls
            sortOptions={sortOptions}
            sort={sort}
            onSortChange={(next) =>
              setSorting(next ? [{ id: next.columnId, desc: next.descending }] : [])
            }
            selectAll={
              ticks?.any ? { checked: ticks.all, onChange: ticks.toggleAll } : undefined
            }
          />
          <ul
            aria-label={label}
            className="m-0 grid list-none grid-cols-1 gap-2 p-0 @2xl:grid-cols-2"
          >
            {rows.map(({ id, original }) => (
              <li key={id} className="min-w-0">
                {list ? (
                  <ListCard
                    row={original}
                    columns={list}
                    selected={ticks?.isSelected(original) ?? false}
                    onSelectedChange={
                      ticks?.canSelect(original)
                        ? (selected) => ticks.toggle(original, selected)
                        : undefined
                    }
                    onRowClick={onRowClick}
                  />
                ) : (
                  renderMobileCard?.(original)
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div
          className={cn(
            surface &&
              // `overflow-clip`, not `overflow-hidden`: a clipping scroll
              // container would stop the table's scrollbar from sticking.
              "overflow-clip rounded-lg border border-border bg-card",
          )}
        >
          <Table
            aria-label={label}
            className={cn(fixedLayout && "table-fixed")}
            style={minWidth ? { minWidth } : undefined}
          >
            <TableHeader>{headerRow}</TableHeader>
            <TableBody>{bodyRows}</TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
