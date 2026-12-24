import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Table2 } from "lucide-react";
import {
  dashboardStatusToKind,
  framesToTable,
  toDashboardStatus,
  type TableCell,
  type TableColumn,
  type VisualizationProps,
} from "@checkstack/dashboards-common";
import {
  Button,
  FactList,
  StatusBadge,
  Table,
  TableBody,
  TableCell as UiTableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  touchTarget,
  NoValue,
} from "@checkstack/ui";
import { formatTimestamp, formatValue } from "../lib/format";
import { TableOptionsSchema, parseOptions } from "../lib/viz-options";
import { PanelMessage } from "../components/option-fields";
import { PanelNote } from "../components/PanelNote";
import { panelNote } from "../lib/series-names";
import { tableDensity } from "./table-density.logic";
import { statusLabel } from "./status-label.logic";

export const StatusChip: React.FC<{ raw: TableCell; label?: string }> = ({ raw, label }) => {
  const status = toDashboardStatus(typeof raw === "string" ? raw : null);
  return <StatusBadge status={dashboardStatusToKind({ status })} label={label} size="sm" />;
};

function renderCell({
  column,
  row,
  unitOverride,
  decimals,
}: {
  column: TableColumn;
  row: Record<string, TableCell>;
  unitOverride: string;
  decimals: number | undefined;
}): React.ReactNode {
  const value = row[column.key] ?? null;
  if (value === null || value === undefined) return <NoValue />;
  switch (column.type) {
    case "number": {
      return formatValue({
        value: typeof value === "number" ? value : Number(value),
        unit: unitOverride === "none" ? column.unit : unitOverride,
        decimals,
      });
    }
    case "time": {
      return typeof value === "number" ? formatTimestamp(value) : String(value);
    }
    case "status": {
      return <StatusChip raw={value} label={statusLabel({ column, row })} />;
    }
    default: {
      return String(value);
    }
  }
}

function compareCells(a: TableCell, b: TableCell): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

/** Sortable table of table frames (time series become one row per series). */
export const TableViz: React.FC<VisualizationProps> = ({ frames, options: raw, width }) => {
  const options = parseOptions({ schema: TableOptionsSchema, options: raw });
  const table = useMemo(
    () => framesToTable({ frames, reducer: options.reducer }),
    [frames, options.reducer],
  );
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const rows = useMemo(() => {
    if (!sort) return table.rows;
    return table.rows.toSorted((a, b) => sort.dir * compareCells(a[sort.key] ?? null, b[sort.key] ?? null));
  }, [table.rows, sort]);

  const note = useMemo(() => panelNote({ frames }), [frames]);

  const density = tableDensity({ width, columnCount: table.columns.length });
  const compact = density === "compact";

  if (table.rows.length === 0) {
    return <PanelMessage icon={<Table2 className="h-6 w-6" />} title="No data" description="Nothing was recorded in this time range." />;
  }

  if (density === "stacked") {
    const [titleColumn, ...otherColumns] = table.columns;
    return (
      <div className="flex h-full min-h-0 w-full flex-col">
        <div
          // The rows hold no control, so the scroller itself takes the focus.
          tabIndex={0}
          role="region"
          aria-label="Rows"
          className="min-h-0 w-full flex-1 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ul className="divide-y divide-border/60 text-sm">
            {rows.map((row, i) => (
              <li key={i} className="space-y-1 px-2 py-2">
                {titleColumn && (
                  <p className="font-medium">
                    {renderCell({
                      column: titleColumn,
                      row,
                      unitOverride: options.unit,
                      decimals: options.decimals,
                    })}
                  </p>
                )}
                <FactList
                  size="sm"
                  facts={otherColumns.map((c) => ({
                    key: c.key,
                    label: c.label,
                    value: (
                      <span className="tabular-nums">
                        {renderCell({
                          column: c,
                          row,
                          unitOverride: options.unit,
                          decimals: options.decimals,
                        })}
                      </span>
                    ),
                  }))}
                />
              </li>
            ))}
          </ul>
        </div>
        {note !== undefined && <PanelNote>{note}</PanelNote>}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="min-h-0 w-full flex-1 overflow-auto">
        {/* bare: the panel body is this table's own scrollport (no second scroller). */}
        <Table bare density={compact ? "compact" : "default"} className={compact ? "text-xs" : "text-sm"}>
          {options.showHeader && (
            // shell-sticky-ok: pins to the panel's own overflow-auto scrollport
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow className="hover:bg-transparent">
                {table.columns.map((c) => {
                  const active = sort?.key === c.key;
                  return (
                    <TableHead
                      key={c.key}
                      aria-sort={
                        active ? (sort.dir === -1 ? "descending" : "ascending") : undefined
                      }
                      className={cn(
                        "select-none",
                        compact ? "px-1.5" : "px-2",
                        c.type === "number" && "text-right",
                      )}
                    >
                      <Button
                        variant="ghost"
                        size="inline"
                        className={cn("gap-1 text-xs text-muted-foreground hover:text-foreground", touchTarget)}
                        onClick={() =>
                          setSort((prev) =>
                            prev?.key === c.key
                              ? prev.dir === -1
                                ? { key: c.key, dir: 1 }
                                : null
                              : { key: c.key, dir: -1 },
                          )
                        }
                      >
                        {c.label}
                        {active &&
                          (sort.dir === -1 ? (
                            <ArrowDown className="h-3 w-3" />
                          ) : (
                            <ArrowUp className="h-3 w-3" />
                          ))}
                      </Button>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
          )}
          <TableBody>
            {rows.map((row, i) => (
              <TableRow key={i}>
                {table.columns.map((c) => (
                  <UiTableCell
                    key={c.key}
                    title={c.type === "string" ? String(row[c.key] ?? "") : undefined}
                    className={cn(
                      c.type === "string" ? "truncate" : "whitespace-nowrap",
                      compact ? "px-1.5" : "px-2",
                      c.type === "string" && (compact ? "max-w-32" : "max-w-xs"),
                      c.type === "number" && "text-right tabular-nums",
                    )}
                  >
                    {renderCell({
                      column: c,
                      row,
                      unitOverride: options.unit,
                      decimals: options.decimals,
                    })}
                  </UiTableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {note !== undefined && <PanelNote>{note}</PanelNote>}
    </div>
  );
};
