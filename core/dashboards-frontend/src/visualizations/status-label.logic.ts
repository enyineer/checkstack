import type { TableCell, TableColumn } from "@checkstack/dashboards-common";

/** The row's own word for its status (`labelKey`), or `undefined` for the general one. */
export function statusLabel({
  column,
  row,
}: {
  column: TableColumn;
  row: Record<string, TableCell>;
}): string | undefined {
  const label = column.labelKey === undefined ? undefined : row[column.labelKey];
  return typeof label === "string" && label !== "" ? label : undefined;
}
