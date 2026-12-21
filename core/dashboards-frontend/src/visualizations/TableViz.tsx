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
import { StatusBadge, cn, focusRing } from "@checkstack/ui";
import { formatTimestamp, formatValue } from "../lib/format";
import { TableOptionsSchema, parseOptions } from "../lib/viz-options";
import { PanelMessage } from "../components/option-fields";
import { tableDensity } from "./table-density.logic";

export const StatusChip: React.FC<{ raw: TableCell }> = ({ raw }) => {
  const status = toDashboardStatus(typeof raw === "string" ? raw : null);
  return <StatusBadge status={dashboardStatusToKind({ status })} size="sm" />;
};

function renderCell({
  column,
  value,
  unitOverride,
  decimals,
}: {
  column: TableColumn;
  value: TableCell;
  unitOverride: string;
  decimals: number | undefined;
}): React.ReactNode {
  if (value === null || value === undefined) return <span className="text-muted-foreground">–</span>;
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
      return <StatusChip raw={value} />;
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

  const density = tableDensity({ width, columnCount: table.columns.length });
  const compact = density === "compact";

  if (table.rows.length === 0) {
    return <PanelMessage icon={<Table2 className="h-6 w-6" />} title="No rows" />;
  }

  if (density === "stacked") {
    const [titleColumn, ...otherColumns] = table.columns;
    return (
      <ul className="h-full w-full divide-y divide-border/60 overflow-auto text-sm">
        {rows.map((row, i) => (
          <li key={i} className="space-y-1 px-2 py-2">
            {titleColumn && (
              <p className="font-medium">
                {renderCell({
                  column: titleColumn,
                  value: row[titleColumn.key] ?? null,
                  unitOverride: options.unit,
                  decimals: options.decimals,
                })}
              </p>
            )}
            <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
              {otherColumns.map((c) => (
                <div key={c.key} className="flex min-w-0 items-baseline justify-between gap-2">
                  <dt className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">{c.label}</dt>
                  <dd className="shrink-0 tabular-nums">
                    {renderCell({
                      column: c,
                      value: row[c.key] ?? null,
                      unitOverride: options.unit,
                      decimals: options.decimals,
                    })}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="h-full w-full overflow-auto">
      <table className={cn("w-full border-collapse", compact ? "text-xs" : "text-sm")}>
        {options.showHeader && (
          // shell-sticky-ok: pins to the panel's own overflow-auto scrollport
          <thead className="sticky top-0 z-10 bg-card">
            <tr>
              {table.columns.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th
                    key={c.key}
                    aria-sort={
                      active ? (sort.dir === -1 ? "descending" : "ascending") : undefined
                    }
                    className={cn(
                      "select-none border-b border-border py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground",
                      compact ? "px-1.5" : "px-2",
                      c.type === "number" ? "text-right" : "text-left",
                    )}
                  >
                    <button
                      type="button"
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded-sm font-medium",
                        focusRing,
                      )}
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
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-border/60 last:border-0 hover:bg-accent/30">
              {table.columns.map((c) => (
                <td
                  key={c.key}
                  className={cn(
                    "truncate py-1.5",
                    compact ? "max-w-32 px-1.5" : "max-w-xs px-2",
                    c.type === "number" && "text-right tabular-nums",
                  )}
                >
                  {renderCell({
                    column: c,
                    value: row[c.key] ?? null,
                    unitOverride: options.unit,
                    decimals: options.decimals,
                  })}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
