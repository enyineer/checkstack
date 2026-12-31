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
import { isOwnControl } from "../ownControl";
import { hasRowActions } from "../RowActions";
import { DataTableFilterBar } from "./DataTableFilterBar";
import {
  EMPTY_TABLE_FILTERS,
  activeNarrowing,
  applyTableFilters,
  columnDerivedFacets,
  type DataTableFilterState,
} from "./facets.logic";
import { CardListControls, type ListSort } from "./CardListControls";
import { ListCard } from "./ListCard";
import { drawnColumns, selectionView, type DrawnColumn } from "./drawn-columns";
import { columnWidthPx } from "./table-layout.logic";
import { NAME_CELL_ATTRIBUTE, useListLayout } from "./useListLayout";
import { EmptyState } from "../EmptyState";
import { NoResultsState } from "../NoResultsState";
import type { DataTableProps } from "./types";

export type { DataTableProps } from "./types";
export type { SortValue } from "./helpers";

/** Empty, frozen default so an unfiltered table allocates no facet array. */
const NO_FACETS: readonly [] = [];

/**
 * The name takes the spare room (`w-full`, which a width would beat). It would
 * squeeze the others to their longest word, so a declared width is also the
 * least a column gets.
 */
function headStyle<TData>({
  column,
}: {
  column: DrawnColumn<TData>;
}): React.CSSProperties | undefined {
  return column.isName ? undefined : { width: column.width, minWidth: column.width };
}

/**
 * The one component for every list. Describe the columns by what they are
 * ({@link ListColumns}) and name what the list holds (`noun`); the table does
 * the rest:
 *
 * - It looks at its OWN width, not the screen's. Low-priority columns go first,
 *   then rows become cards. A list never scrolls sideways.
 * - The row above it is always: view switch, search, filters, "Clear filters",
 *   and how many there are ("3 of 12 systems").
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

  // Sorting, searching and filtering read the same columns in both layouts.
  const dataColumns = React.useMemo<readonly DrawnColumn<TData>[]>(
    () => drawnColumns({ columns, showActions: false }),
    [columns],
  );

  const searchAccessors = React.useMemo(
    () => dataColumns.flatMap((c) => (c.searchValue ? [c.searchValue] : [])),
    [dataColumns],
  );
  const active = activeNarrowing({ state: activeFilters });
  const filtersActive = active.search || active.filters;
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

  const allColumns: readonly DrawnColumn<TData>[] = drawnColumns({
    columns,
    selection: ticks,
    showActions: originals.some((row) => hasRowActions(columns.actions?.(row))),
  });

  const nameColumn = allColumns.find((col) => col.isName);
  const { ref: rootRef, layout } = useListLayout({
    columns: allColumns,
    nameWidth: nameColumn ? columnWidthPx(nameColumn) : 0,
    rows,
    rowSet: React.useMemo(
      () =>
        rows
          .map((row) => row.id)
          .toSorted()
          .join("\n"),
      [rows],
    ),
  });
  const visibleColumns = allColumns.filter((col) => !layout.hidden.includes(col.id));

  const headerRow = (
    <TableRow>
      {visibleColumns.map((col) => {
        const canSortColumn = canSort && col.sortValue !== undefined;
        const column = canSortColumn ? table.getColumn(col.id) : undefined;
        const sorted = column?.getIsSorted() ?? false;
        return (
          <TableHead
            key={col.id}
            className={cn(col.isName && "w-full max-w-0", col.headClassName)}
            style={headStyle({ column: col })}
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
            className={cn(col.isName && "w-full max-w-0", col.cellClassName)}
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

  // One page of a longer list has no number of its own: its pages say it.
  const count =
    sortable && data.length > 0 && (showSearch || shownFacets.length > 0)
      ? { shown: rows.length, total: data.length }
      : undefined;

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

  const embedded = surface !== true;
  // Only a table that touches the edges of its card brings the distance itself.
  // Inside a section with padding it would indent the search box a second time.
  const inset = surface === "flush";
  const label = noun.plural.charAt(0).toUpperCase() + noun.plural.slice(1);

  return (
    <div
      ref={rootRef}
      // For tests: a list must never scroll sideways.
      data-list=""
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
              noun={noun}
              count={count}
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
            // As high as the first line of the filters, so a small button sits in
            // its middle however many lines the filters wrap to.
            <div className="flex min-h-8 shrink-0 items-center gap-2 [@media(pointer:coarse)]:min-h-11">
              {toolbar}
            </div>
          )}
        </div>
      )}

      {isEmpty ? (
        (emptyState ?? <EmptyState title={`No ${noun.plural}`} embedded={embedded} />)
      ) : rows.length === 0 ? (
        <NoResultsState
          resource={noun.plural}
          hint={noResultsHint}
          embedded={embedded}
          onClear={filtersActive || onClearFilters ? clearFilters : undefined}
          // A page that narrows the rows itself clears that too.
          active={{
            search: active.search,
            filters:
              active.filters || !active.search || (narrowed && onClearFilters !== undefined),
          }}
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
                <ListCard
                  row={original}
                  columns={columns}
                  selected={ticks?.isSelected(original) ?? false}
                  onSelectedChange={
                    ticks?.canSelect(original)
                      ? (selected) => ticks.toggle(original, selected)
                      : undefined
                  }
                  onRowClick={onRowClick}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div
          className={cn(
            !embedded &&
              // `overflow-clip`, not `overflow-hidden`: a clipping scroll
              // container would stop the table's scrollbar from sticking.
              "overflow-clip rounded-lg border border-border bg-card",
          )}
        >
          <Table
            aria-label={label}
            className={cn(fixedLayout && "table-fixed")}
          >
            <TableHeader>{headerRow}</TableHeader>
            <TableBody>{bodyRows}</TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
