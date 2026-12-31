import * as React from "react";
import { StatusGlyph } from "../status/StatusGlyph";
import type { ListStatusColumn } from "./list-columns";

/** A row's status, the same in table and card. */
export function ListStatus<TData>({
  column,
  row,
}: {
  column: ListStatusColumn<TData>;
  row: TData;
}): React.ReactElement {
  if (column.cell) return <>{column.cell(row)}</>;
  const { status, word } = column.value(row);
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <StatusGlyph status={status} />
      {word}
    </span>
  );
}
