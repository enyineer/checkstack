import type * as React from "react";
import { Checkbox } from "../Checkbox";
import { hasRowActions, RowActionCluster } from "../RowActions";
import { ListName } from "./ListName";
import { ListStatus } from "./ListStatus";
import type { ListColumns } from "./list-columns";
import type { ListSelection } from "./types";
import type { SortValue } from "./helpers";
import type { DataTableColumnFilter } from "./facets.logic";
import type { ColumnPriority } from "./table-layout.logic";

/** A column as the table draws it, made from the slots of {@link ListColumns}. */
export interface DrawnColumn<TData> extends DataTableColumnFilter<TData> {
  id: string;
  header: React.ReactNode;
  cell: (row: TData) => React.ReactNode;
  width: string;
  sortValue?: (row: TData) => SortValue;
  searchValue?: (row: TData) => string;
  headClassName?: string;
  cellClassName?: string;
  priority?: ColumnPriority;
  /** The name column: it takes the spare width and must stay readable. */
  isName?: boolean;
}

const NAME_WIDTH = "16rem";
const COLUMN_WIDTH = "8rem";
const ACTIONS_WIDTH = "5rem";
const SELECT_WIDTH = "2.5rem";

/** Checkbox state of the rows on screen. */
export interface SelectionView<TData> {
  canSelect: (row: TData) => boolean;
  isSelected: (row: TData) => boolean;
  toggle: (row: TData, selected: boolean) => void;
  /** Every tickable row on screen is ticked. */
  all: boolean;
  /** There is something to tick. */
  any: boolean;
  toggleAll: (selected: boolean) => void;
}

/**
 * The selection as the table and the cards use it. "Select all" means the rows
 * on screen: it adds or removes those and leaves ticked rows a filter hides.
 */
export function selectionView<TData>({
  selection,
  rows,
  getRowId,
}: {
  selection: ListSelection<TData>;
  rows: readonly TData[];
  getRowId: (row: TData) => string;
}): SelectionView<TData> {
  const canSelect = selection.canSelect ?? (() => true);
  const ids = rows.filter((row) => canSelect(row)).map((row) => getRowId(row));
  const change = ({ changed, selected }: { changed: string[]; selected: boolean }) => {
    const next = new Set(selection.selected);
    for (const id of changed) {
      if (selected) next.add(id);
      else next.delete(id);
    }
    selection.onSelectedChange(next);
  };
  return {
    canSelect,
    isSelected: (row) => selection.selected.has(getRowId(row)),
    toggle: (row, selected) => change({ changed: [getRowId(row)], selected }),
    all: ids.length > 0 && ids.every((id) => selection.selected.has(id)),
    any: ids.length > 0,
    toggleAll: (selected) => change({ changed: ids, selected }),
  };
}

/** The table form of {@link ListColumns}: status, name, facts, actions. */
export function drawnColumns<TData>({
  columns,
  selection,
  showActions,
}: {
  columns: ListColumns<TData>;
  selection?: SelectionView<TData>;
  /** Some row has an action. */
  showActions: boolean;
}): DrawnColumn<TData>[] {
  const { name, status, facts = [], actions } = columns;
  const drawn: DrawnColumn<TData>[] = [];

  if (selection) {
    drawn.push({
      id: "select",
      width: SELECT_WIDTH,
      header: selection.any && (
        <span className="flex">
          <Checkbox
            checked={selection.all}
            onCheckedChange={selection.toggleAll}
            aria-label="Select all"
          />
        </span>
      ),
      cell: (row) =>
        selection.canSelect(row) && (
          <span className="flex">
            <Checkbox
              checked={selection.isSelected(row)}
              onCheckedChange={(checked) => selection.toggle(row, checked)}
              aria-label={`Select ${name.text(row)}`}
            />
          </span>
        ),
    });
  }

  if (status) {
    drawn.push({
      id: status.id ?? "status",
      header: "Status",
      width: status.width ?? COLUMN_WIDTH,
      sortValue: status.sortValue,
      filterValue: status.filterValue,
      filterOptions: status.filterOptions,
      filterKind: status.filterKind,
      filterLabel: status.filterLabel,
      cell: (row) => <ListStatus column={status} row={row} />,
    });
  }

  drawn.push({
    id: name.id ?? "name",
    header: name.nameOf ?? "Name",
    width: name.width ?? NAME_WIDTH,
    isName: true,
    sortValue: name.text,
    searchValue: (row) => [name.text(row), name.searchValue?.(row)].filter(Boolean).join(" "),
    cell: (row) => <ListName column={name} row={row} />,
  });

  for (const { numeric, card: _card, width, cell, ...fact } of facts) {
    drawn.push({
      ...fact,
      width: width ?? COLUMN_WIDTH,
      headClassName: numeric ? "text-right" : undefined,
      // A single long word breaks instead of widening the column.
      cellClassName: numeric ? "text-right tabular-nums" : "[overflow-wrap:anywhere]",
      cell,
    });
  }

  if (actions && showActions) {
    drawn.push({
      id: "actions",
      header: <span className="sr-only">Actions</span>,
      width: ACTIONS_WIDTH,
      cell: (row) => {
        const set = actions(row);
        return hasRowActions(set) && <RowActionCluster set={set} name={name.text(row)} />;
      },
    });
  }
  return drawn;
}
